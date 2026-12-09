'use strict';

/**
 * 云函数 rank：全服榜提交 / 查询。
 *
 * 权限设计：rank 集合设为「仅云函数可读写」，客户端不能直写数据库；
 * game.json 里 disableSetUserStorageFromMiniProgram = true，托管数据也只允许后台写。
 *
 * 防作弊：客户端只上报 { mode, seed, inputs[], score, round }，
 * 这里用同一份玩法核心（lib/gameplay，由 tools/build.js 同步）重放一遍，
 * 重放分数与上报分数一致才落库。
 */
const cloud = require('wx-server-sdk');
const tables = require('./lib/generated/tables.js');
const { validateTables } = require('./lib/config/validator.js');
const { verify } = require('./lib/gameplay/replay.js');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;
const COLLECTION = 'rank';
const RANK_KEY = tables.rank.storageKey;
const MAX_INPUTS = 20000;

// 冷启动即校验配置表：云端与客户端必须是同一份数值
const tableErrors = validateTables(tables);
if (tableErrors.length) {
  throw new Error('配置表校验失败：' + tableErrors.join('; '));
}

function sanitizeRecord(record) {
  if (!record || typeof record !== 'object') return null;
  if (!tables.mode.rows.some((m) => m.id === record.mode)) return null;
  if (!Number.isInteger(record.seed)) return null;
  if (!Number.isInteger(record.score) || record.score < 0) return null;
  if (!Number.isInteger(record.round) || record.round < 1) return null;
  if (!Array.isArray(record.inputs) || record.inputs.length > MAX_INPUTS) return null;
  const inputs = [];
  for (const ev of record.inputs) {
    if (!ev || !Number.isInteger(ev.f) || typeof ev.x !== 'number' || typeof ev.y !== 'number') return null;
    if (!isFinite(ev.x) || !isFinite(ev.y)) return null;
    inputs.push({ f: ev.f, x: ev.x, y: ev.y });
  }
  return {
    mode: record.mode,
    seed: record.seed,
    score: record.score,
    round: record.round,
    inputs
  };
}

async function submit(openid, event) {
  const record = sanitizeRecord(event.record);
  if (!record) return { ok: false, reason: 'bad_record' };

  const v = verify(tables, record);
  if (!v.ok) {
    // 不一致：丢弃并返回服务端算出的分数，便于排查
    return { ok: false, reason: 'verify_failed', server: v.server };
  }

  const now = new Date();
  const cur = await db.collection(COLLECTION).doc(openid).get().catch(() => null);
  const prev = cur && cur.data ? cur.data : null;
  const isBest = !prev || v.server.score > prev.score;

  if (isBest) {
    await db.collection(COLLECTION).doc(openid).set({
      data: {
        score: v.server.score,
        round: v.server.round,
        mode: record.mode,
        totalHits: v.server.totalHits,
        updatedAt: now
      }
    });
  }

  // 同步写入托管数据（好友榜同源）：云调用 storage.setUserStorage
  // 注意：文档中 value 类型标注为 number，但排行榜要求 value 为含 wxgame 字段的 JSON 字符串，
  // 这里按字符串上报；若云调用返回错误码，不影响全服榜（仅好友榜可能缺少该条）。
  let storageOk = false;
  let storageErr = null;
  try {
    const res = await cloud.openapi.storage.setUserStorage({
      openid,
      kvList: [
        {
          key: RANK_KEY,
          value: JSON.stringify({
            wxgame: { score: v.server.score, update_time: Math.floor(now.getTime() / 1000) },
            round: v.server.round,
            mode: record.mode
          })
        }
      ]
    });
    storageOk = !res || res.errcode === 0;
    storageErr = res && res.errcode ? res.errmsg : null;
  } catch (e) {
    storageErr = e && e.message ? e.message : String(e);
  }

  return {
    ok: true,
    score: v.server.score,
    round: v.server.round,
    best: isBest ? v.server.score : prev.score,
    isBest,
    storageOk,
    storageErr
  };
}

async function list(openid, event) {
  const offset = Math.max(0, Number(event.offset) || 0);
  const limit = Math.min(100, Math.max(1, Number(event.limit) || tables.rank.pageSize));

  const col = db.collection(COLLECTION);
  const [top, total, mine] = await Promise.all([
    col.orderBy('score', 'desc').skip(offset).limit(limit).get(),
    col.count(),
    col.doc(openid).get().catch(() => null)
  ]);

  const my = mine && mine.data ? mine.data : null;
  let myRank = null;
  if (my) {
    const higher = await col.where({ score: _.gt(my.score) }).count();
    myRank = higher.total + 1;
  }

  return {
    ok: true,
    list: top.data.map((d, i) => ({
      rank: offset + i + 1,
      score: d.score,
      round: d.round,
      mode: d.mode,
      isSelf: false // 列表里不暴露 openid；"我"的名次通过 myRank 返回
    })),
    total: total.total,
    myRank,
    myScore: my ? my.score : 0,
    myRound: my ? my.round : 0
  };
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, reason: 'no_openid' };

  try {
    switch (event && event.action) {
      case 'submit':
        return await submit(OPENID, event);
      case 'list':
        return await list(OPENID, event);
      default:
        return { ok: false, reason: 'unknown_action' };
    }
  } catch (e) {
    return { ok: false, reason: 'server_error', message: e && e.message ? e.message : String(e) };
  }
};
