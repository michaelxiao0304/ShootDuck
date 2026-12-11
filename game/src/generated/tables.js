/* 由 tools/build.js 从 config/*.json 生成，请勿手改。改数值只改 config/ 下的表。 */
module.exports = {
  "global": {
    "schemaVersion": 1,
    "core": {
      "w": 256,
      "h": 240
    },
    "field": {
      "skyTop": 12,
      "horizonY": 150,
      "grassTopY": 168,
      "spawnY": 172,
      "spawnXMin": 28,
      "spawnXMax": 228,
      "spawnDirIds": [
        "NE",
        "N",
        "NW"
      ],
      "escapeDirIds": [
        "NE",
        "N",
        "NW"
      ],
      "noDownBelowY": 126,
      "clayStartXMin": 96,
      "clayStartXMax": 160,
      "clayStartY": 158,
      "clayEndXMin": 16,
      "clayEndXMax": 240,
      "clayEndYMin": 24,
      "clayEndYMax": 118
    },
    "loop": {
      "stepHz": 60,
      "maxDeltaMs": 250
    },
    "render": {
      "maxPixelRatio": 3,
      "minUiTouchPx": 44,
      "safeInsetFallback": 12,
      "capsuleGapPx": 8
    },
    "audio": {
      "bgmVolume": 0.3,
      "sfxVolume": 0.7
    },
    "storage": {
      "best": "sd_best",
      "mute": "sd_mute"
    },
    "session": {
      "targetsPerRound": 10,
      "introFrames": 100,
      "groupIntroFrames": 56,
      "groupShowFrames": 84,
      "groupShowFramesNoDog": 30,
      "roundResultFrames": 160,
      "maxRounds": 99,
      "maxFrames": 216000,
      "goodEveryRounds": 10
    }
  },
  "round": {
    "schemaVersion": 1,
    "rows": [
      {
        "id": "r1_10",
        "roundFrom": 1,
        "roundTo": 10,
        "passLine": 6,
        "speedLevel": 1
      },
      {
        "id": "r11_12",
        "roundFrom": 11,
        "roundTo": 12,
        "passLine": 7,
        "speedLevel": 2
      },
      {
        "id": "r13_14",
        "roundFrom": 13,
        "roundTo": 14,
        "passLine": 8,
        "speedLevel": 2
      },
      {
        "id": "r15_19",
        "roundFrom": 15,
        "roundTo": 19,
        "passLine": 9,
        "speedLevel": 3
      },
      {
        "id": "r20_99",
        "roundFrom": 20,
        "roundTo": 99,
        "passLine": 10,
        "speedLevel": 3
      }
    ]
  },
  "score": {
    "schemaVersion": 1,
    "duck": [
      {
        "id": "d1_5",
        "roundFrom": 1,
        "roundTo": 5,
        "points": {
          "black": 500,
          "blue": 1000,
          "red": 1500
        }
      },
      {
        "id": "d6_10",
        "roundFrom": 6,
        "roundTo": 10,
        "points": {
          "black": 800,
          "blue": 1600,
          "red": 2400
        }
      },
      {
        "id": "d11_99",
        "roundFrom": 11,
        "roundTo": 99,
        "points": {
          "black": 1000,
          "blue": 2000,
          "red": 3000
        }
      }
    ],
    "clay": [
      {
        "id": "c1_5",
        "roundFrom": 1,
        "roundTo": 5,
        "clayPoints": 1000
      },
      {
        "id": "c6_10",
        "roundFrom": 6,
        "roundTo": 10,
        "clayPoints": 1500
      },
      {
        "id": "c11_99",
        "roundFrom": 11,
        "roundTo": 99,
        "clayPoints": 2000
      }
    ],
    "perfect": [
      {
        "id": "p1_10",
        "roundFrom": 1,
        "roundTo": 10,
        "bonus": 10000
      },
      {
        "id": "p11_15",
        "roundFrom": 11,
        "roundTo": 15,
        "bonus": 15000
      },
      {
        "id": "p16_20",
        "roundFrom": 16,
        "roundTo": 20,
        "bonus": 20000
      },
      {
        "id": "p21_99",
        "roundFrom": 21,
        "roundTo": 99,
        "bonus": 30000
      }
    ]
  },
  "target": {
    "schemaVersion": 1,
    "dirs": [
      {
        "id": "E",
        "dx": 1,
        "dy": 0
      },
      {
        "id": "NE",
        "dx": 0.7071,
        "dy": -0.7071
      },
      {
        "id": "N",
        "dx": 0,
        "dy": -1
      },
      {
        "id": "NW",
        "dx": -0.7071,
        "dy": -0.7071
      },
      {
        "id": "W",
        "dx": -1,
        "dy": 0
      },
      {
        "id": "SW",
        "dx": -0.7071,
        "dy": 0.7071
      },
      {
        "id": "S",
        "dx": 0,
        "dy": 1
      },
      {
        "id": "SE",
        "dx": 0.7071,
        "dy": 0.7071
      }
    ],
    "spawn": {
      "duckTypeIds": [
        "black",
        "blue",
        "red"
      ],
      "clayTypeId": "clay"
    },
    "rows": [
      {
        "id": "black",
        "kind": "duck",
        "scoreKey": "black",
        "speed": [
          1.05,
          1.3,
          1.55
        ],
        "turnInterval": [
          54,
          46,
          38
        ],
        "maxTurns": [
          3,
          3,
          2
        ],
        "escapeFrames": [
          330,
          280,
          240
        ],
        "escapeSpeedMul": 1.5,
        "fallSpeed": 2.2,
        "fallsOnHit": true,
        "hitFreezeFrames": 8,
        "hitBox": {
          "w": 14,
          "h": 12
        },
        "hitPad": 3,
        "colors": {
          "body": "#2c2b3a",
          "wing": "#4a4a63",
          "beak": "#f5a623",
          "eye": "#ffffff"
        }
      },
      {
        "id": "blue",
        "kind": "duck",
        "scoreKey": "blue",
        "speed": [
          1.3,
          1.6,
          1.9
        ],
        "turnInterval": [
          46,
          40,
          34
        ],
        "maxTurns": [
          3,
          2,
          2
        ],
        "escapeFrames": [
          290,
          250,
          210
        ],
        "escapeSpeedMul": 1.5,
        "fallSpeed": 2.4,
        "fallsOnHit": true,
        "hitFreezeFrames": 8,
        "hitBox": {
          "w": 14,
          "h": 12
        },
        "hitPad": 3,
        "colors": {
          "body": "#2f6fd6",
          "wing": "#6ea4f2",
          "beak": "#f5a623",
          "eye": "#ffffff"
        }
      },
      {
        "id": "red",
        "kind": "duck",
        "scoreKey": "red",
        "speed": [
          1.6,
          1.95,
          2.3
        ],
        "turnInterval": [
          40,
          34,
          28
        ],
        "maxTurns": [
          2,
          2,
          2
        ],
        "escapeFrames": [
          250,
          215,
          185
        ],
        "escapeSpeedMul": 1.6,
        "fallSpeed": 2.6,
        "fallsOnHit": true,
        "hitFreezeFrames": 8,
        "hitBox": {
          "w": 14,
          "h": 12
        },
        "hitPad": 3,
        "colors": {
          "body": "#d63a2f",
          "wing": "#f28a7a",
          "beak": "#ffd23f",
          "eye": "#ffffff"
        }
      },
      {
        "id": "clay",
        "kind": "clay",
        "scoreKey": "clay",
        "lifeFrames": [
          150,
          125,
          105
        ],
        "minScale": 0.25,
        "fallsOnHit": false,
        "hitFreezeFrames": 6,
        "hitBox": {
          "w": 18,
          "h": 9
        },
        "hitPad": 3,
        "colors": {
          "body": "#e2712d",
          "wing": "#f7b27a"
        }
      }
    ]
  },
  "mode": {
    "schemaVersion": 1,
    "rows": [
      {
        "id": "A",
        "targetsPerGroup": 1,
        "groupsPerRound": 10,
        "shotsPerGroup": 3,
        "targetKind": "duck",
        "hasDog": true
      },
      {
        "id": "B",
        "targetsPerGroup": 2,
        "groupsPerRound": 5,
        "shotsPerGroup": 3,
        "targetKind": "duck",
        "hasDog": true
      },
      {
        "id": "C",
        "targetsPerGroup": 2,
        "groupsPerRound": 5,
        "shotsPerGroup": 3,
        "targetKind": "clay",
        "hasDog": false
      }
    ]
  },
  "ui": {
    "schemaVersion": 1,
    "colors": {
      "skyBands": [
        "#3b8fe0",
        "#4c9fea",
        "#63b2f2",
        "#7fc4f7",
        "#9dd4fa",
        "#bce2fc"
      ],
      "cloud": "#ffffff",
      "hillFar": "#6aa87a",
      "hill": "#3f7d4a",
      "treeTrunk": "#6b4a2a",
      "treeLeaf": "#2f6b3a",
      "treeLeafLight": "#3f8a4a",
      "grassBack": "#4c9a3f",
      "grassFront": "#2f7a2f",
      "grassDark": "#1f5a22",
      "ground": "#8a6a3a",
      "groundDark": "#6f5229",
      "hudBg": "#000000",
      "hudText": "#ffffff",
      "hudLabel": "#ffd23f",
      "hudPass": "#4aa3ff",
      "bullet": "#ffd23f",
      "bulletEmpty": "#555555",
      "hitMark": "#ffffff",
      "hitEmpty": "#3a3a3a",
      "missMark": "#ff5a4a",
      "floatScore": "#ffffff",
      "escapeTipBg": "#ffffff",
      "escapeTipText": "#2c2b3a",
      "feather": "#ffffff",
      "dogBody": "#c8894a",
      "dogDark": "#7a4a22",
      "dogLight": "#f2d6a8",
      "dogNose": "#2a1c14",
      "uiPanel": "#101622",
      "uiPanelBorder": "#ffd23f",
      "uiButton": "#243a66",
      "uiButtonDown": "#16264a",
      "uiButtonPrimary": "#2f5fb8",
      "uiButtonDisabled": "#3a3f4a",
      "uiButtonBorder": "#5b79b8",
      "uiButtonText": "#ffffff",
      "uiText": "#ffffff",
      "uiSubText": "#b8c4d8",
      "uiHighlight": "#ffd23f",
      "uiRow": "#1b2436",
      "uiRowSelf": "#3a4f86",
      "uiDim": "rgba(0,0,0,0.62)"
    },
    "anim": {
      "buttonPressMs": 120,
      "sceneFadeMs": 180,
      "floatScoreFrames": 50,
      "floatScoreRise": 0.5,
      "shotMarkFrames": 14,
      "shakeFrames": 8,
      "shakeAmp": 2,
      "flapFrames": 6,
      "dogWalkCycleFrames": 8,
      "dogRiseFrames": 12,
      "dogPoseCycleFrames": 10,
      "resultDelayFrames": 90
    },
    "escape": {
      "tipFrames": 80,
      "tipFadeFrames": 20,
      "tipFontPx": 9,
      "tipPadX": 4,
      "tipPadY": 2,
      "tipOffsetY": 12,
      "featherCount": 4,
      "featherFrames": 55,
      "featherFall": 0.35,
      "featherSpread": 0.25
    },
    "hud": {
      "panelY": 200,
      "marginX": 8,
      "bulletSize": 4,
      "bulletGap": 2,
      "hitCellW": 6,
      "hitCellH": 6,
      "hitCellGap": 2,
      "hitStartX": 34
    },
    "layout": {
      "buttonW": 150,
      "buttonH": 44,
      "buttonGap": 10,
      "smallButtonW": 60,
      "smallButtonH": 40,
      "panelW": 460,
      "panelH": 270,
      "rowH": 36,
      "tabH": 34,
      "listPad": 8
    },
    "banner": {
      "round": "ROUND",
      "pass": "PASS",
      "fail": "FAIL",
      "perfect": "PERFECT!!",
      "good": "GOOD!!",
      "gameOver": "GAME OVER",
      "clear": "ALL CLEAR",
      "passLine": "PASS LINE"
    },
    "font": {
      "cjkPx": 16,
      "family": "sans-serif"
    }
  },
  "text": {
    "schemaVersion": 1,
    "title": "打鸭子",
    "subtitle": "SHOOT DUCK",
    "modeName": {
      "A": "GAME A · 单鸭",
      "B": "GAME B · 双鸭",
      "C": "GAME C · 泥鸽"
    },
    "modeTip": {
      "A": "每组 1 只鸭 · 3 发子弹",
      "B": "每组 2 只鸭 · 共用 3 发",
      "C": "每组 2 个泥鸽 · 共用 3 发"
    },
    "bestLabel": "最高",
    "escapeTips": [
      "飞走啦~",
      "溜了溜了~",
      "拜拜~",
      "跑掉了~"
    ],
    "btn": {
      "rank": "排行榜",
      "mute": "音效：开",
      "unmute": "音效：关",
      "pause": "暂停",
      "resume": "继续",
      "quit": "退出",
      "retry": "再来一局",
      "back": "返回",
      "close": "关闭",
      "friendTab": "好友榜",
      "globalTab": "全服榜",
      "authorize": "授权好友互动",
      "retryLoad": "重试"
    },
    "pauseTitle": "暂停",
    "resultTitle": "本局结束",
    "newRecord": "新纪录！",
    "scoreLabel": "得分",
    "roundLabel": "到达轮次",
    "hitLabel": "命中总数",
    "modeLabel": "模式",
    "rank": {
      "loading": "加载中…",
      "emptyFriend": "还没有好友上榜，快去邀请吧",
      "emptyGlobal": "榜单暂无数据",
      "error": "加载失败",
      "needAuth": "授权后可查看好友排名",
      "myRank": "我的排名",
      "notRanked": "未上榜",
      "friendDelay": "部分好友可能稍后显示",
      "noScore": "暂无成绩",
      "submitOk": "成绩已同步到排行榜",
      "submitFail": "排行榜同步失败，可稍后重试",
      "submitRejected": "成绩未通过校验，未计入排行榜"
    },
    "shareTitle": "我在《打鸭子》{mode} 模式拿了 {score} 分，来比比！",
    "ageTip": "适龄提示：适合 8 周岁及以上玩家",
    "privacyTip": "打开排行榜时才会申请好友互动授权",
    "error": {
      "config": "配置表校验失败",
      "boot": "启动失败"
    }
  },
  "rank": {
    "schemaVersion": 1,
    "storageKey": "score",
    "cloudFunction": "rank",
    "cloudEnv": "",
    "pageSize": 20,
    "scope": "scope.WxFriendInteraction",
    "avatarSize": 26,
    "mockStorageKey": "sd_mock_rank"
  },
  "audio": {
    "schemaVersion": 1,
    "sfx": {
      "shot": {
        "wave": "noise",
        "dur": 0.12,
        "vol": 0.5
      },
      "hit": {
        "wave": "square",
        "notes": [
          880,
          660
        ],
        "noteDur": 0.05,
        "vol": 0.35
      },
      "escape": {
        "wave": "triangle",
        "notes": [
          300,
          240,
          180
        ],
        "noteDur": 0.08,
        "vol": 0.3
      },
      "bark": {
        "wave": "bark",
        "start": [
          640,
          580
        ],
        "peak": [
          760,
          700
        ],
        "end": [
          340,
          300
        ],
        "dur": 0.3,
        "gap": 0.38,
        "attack": 0.015,
        "hold": 0.55,
        "slide": 0.5,
        "vol": 0.45
      },
      "laugh": {
        "wave": "square",
        "notes": [
          400,
          320,
          400,
          320
        ],
        "noteDur": 0.09,
        "vol": 0.28
      },
      "ui": {
        "wave": "square",
        "notes": [
          660
        ],
        "noteDur": 0.04,
        "vol": 0.22
      },
      "round": {
        "wave": "square",
        "notes": [
          523,
          659,
          784
        ],
        "noteDur": 0.09,
        "vol": 0.32
      },
      "perfect": {
        "wave": "square",
        "notes": [
          523,
          659,
          784,
          1047,
          1319
        ],
        "noteDur": 0.09,
        "vol": 0.36
      },
      "over": {
        "wave": "triangle",
        "notes": [
          392,
          330,
          262,
          196
        ],
        "noteDur": 0.16,
        "vol": 0.4
      }
    },
    "bgm": {
      "wave": "square",
      "root": 262,
      "stepSec": 0.19,
      "vol": 0.2,
      "pattern": [
        0,
        4,
        7,
        4,
        0,
        4,
        7,
        9,
        7,
        4,
        0,
        4,
        7,
        null,
        7,
        null,
        5,
        9,
        12,
        9,
        5,
        9,
        12,
        14,
        12,
        9,
        5,
        9,
        12,
        null,
        12,
        null,
        0,
        4,
        7,
        12,
        11,
        9,
        7,
        4,
        5,
        7,
        9,
        7,
        5,
        4,
        2,
        0,
        0,
        4,
        7,
        4,
        9,
        7,
        4,
        2,
        0,
        null,
        0,
        null,
        0,
        null,
        null,
        null
      ]
    }
  }
};
