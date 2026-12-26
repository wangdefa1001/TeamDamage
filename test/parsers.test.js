import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WAIT_MAX,
  WAIT_MIN,
  expandActionCodes,
  isWaitCode,
  normalizeSkillCode,
  parseAdviceDamages,
  parseArtisSets,
  parseBuffList,
  parseCombo,
  parseLoadoutMods,
  parsePieData,
  parseRechargeInfo,
  parseTalent,
  parseTips0,
  serverErrorMsg,
  skillCodeLabel,
  teyvatServer,
} from '../models/teyvatParsers.js'

test('teyvatServer maps UID prefixes correctly', () => {
  assert.equal(teyvatServer('100000001'), 'cn_gf01')
  assert.equal(teyvatServer('500000001'), 'cn_qd01')
  assert.equal(teyvatServer('600000001'), 'us')
  assert.equal(teyvatServer('700000001'), 'eur')
  assert.equal(teyvatServer('800000001'), 'asia')
  assert.equal(teyvatServer('900000001'), 'hk')
})

test('serverErrorMsg extracts code 300 result message', () => {
  assert.equal(
    serverErrorMsg({ code: 300, result: '暂不支持 XXX 的队伍伤害计算' }),
    '暂不支持 XXX 的队伍伤害计算'
  )
  assert.equal(serverErrorMsg({ info: '服务繁忙' }), '服务繁忙')
  assert.equal(serverErrorMsg({}), '提瓦特小助手接口无法访问或返回错误')
})

test('expandActionCodes handles actions, repeats, waits, and invalid input', () => {
  assert.deepEqual(expandActionCodes('e'), ['e'])
  assert.deepEqual(expandActionCodes('长e'), ['e2'])
  assert.deepEqual(expandActionCodes('短E'), ['e1'])
  assert.deepEqual(expandActionCodes('eq'), ['e', 'q'])
  assert.deepEqual(expandActionCodes('a3'), ['a3'])
  assert.deepEqual(expandActionCodes('a'), ['a1'])
  assert.deepEqual(expandActionCodes('zj2'), ['zj', 'zj'])
  assert.deepEqual(expandActionCodes('重击5'), ['zj', 'zj', 'zj', 'zj', 'zj'])
  assert.deepEqual(expandActionCodes('a1*3'), ['a1', 'a1', 'a1'])
  assert.deepEqual(expandActionCodes('a1 3次'), ['a1', 'a1', 'a1'])
  assert.deepEqual(expandActionCodes('等0.5'), [['==', 0.5]])
  assert.deepEqual(expandActionCodes('等待1.25s'), [['==', 1.25]])
  assert.equal(expandActionCodes(`等${WAIT_MIN - 0.05}`), null)
  assert.equal(expandActionCodes(`等${WAIT_MAX + 1}`), null)
  assert.equal(expandActionCodes('e9'), null)
  assert.equal(expandActionCodes('wait'), null)
  assert.equal(expandActionCodes(''), null)
})

test('normalizeSkillCode, isWaitCode and skillCodeLabel', () => {
  assert.equal(normalizeSkillCode('长E'), 'e2')
  assert.equal(normalizeSkillCode('eq'), '')
  assert.equal(normalizeSkillCode('等0.5'), '')
  assert.equal(isWaitCode(['==', 0.5]), true)
  assert.equal(isWaitCode('e'), false)
  assert.equal(skillCodeLabel(['==', 0.5]), '等待0.5s')
  assert.equal(skillCodeLabel('e2'), '长E')
  assert.equal(skillCodeLabel('zj'), '重击')
  assert.equal(skillCodeLabel('a3'), 'A3')
})

test('parseCombo handles member carryover, aliases, and errors', () => {
  const team = [
    { name: '钟离', no: 1 },
    { name: '班尼特', no: 2 },
    { name: '香菱', no: 3 },
  ]
  const known = { 钟离: '钟离', 班尼特: '班尼特', 香菱: '香菱', 申鹤: '申鹤', 班爷: '班尼特' }
  const resolveChar = (n) => (known[n] ? { name: known[n] } : null)

  assert.deepEqual(parseCombo(['钟离长e', '班爷q', 'e'], team, resolveChar), {
    combo: [1, 'e2', 2, 'q', 'e'],
    actions: ['钟离长E', '班尼特Q', '班尼特E'],
  })
  assert.deepEqual(parseCombo(['e', 'q'], team, resolveChar), {
    combo: [1, 'e', 'q'],
    actions: ['钟离E', '钟离Q'],
  })
  assert.match(parseCombo(['e'], team, resolveChar).error || '', /至少要写 2 个动作/)
  assert.match(parseCombo(['等0.5', '等1'], team, resolveChar).error || '', /只有等待/)
  assert.match(parseCombo(['等0.05', 'q'], team, resolveChar).error || '', /等待时间/)
  assert.match(parseCombo(['申鹤e', 'q'], team, resolveChar).error || '', /不在这支队伍里/)
})

test('parseTalent accepts valid forms and rejects ambiguous 4/5-digit input', () => {
  assert.deepEqual(parseTalent('101313'), [10, 13, 13])
  assert.deepEqual(parseTalent('10-13-13'), [10, 13, 13])
  assert.deepEqual(parseTalent('9/10/10'), [9, 10, 10])
  assert.deepEqual(parseTalent('999'), [9, 9, 9])
  assert.deepEqual(parseTalent('10'), [10, 10, 10])
  assert.equal(parseTalent('1013'), null)
  assert.equal(parseTalent('91010'), null)
  assert.equal(parseTalent('16'), null)
  assert.equal(parseTalent('10-16-10'), null)
  assert.equal(parseTalent('0'), null)
})

test('parseArtisSets and parseLoadoutMods resolve all supported modifiers', () => {
  const weapons = { 玛薇卡专武: '焚曜千阳', 讨龙: '讨龙英杰谭' }
  const sets = { 追忆: '追忆之注连', 如雷: '如雷的盛怒', 绝缘: '绝缘之旗印' }
  const resolveWeapon = (n) => (weapons[n] ? { name: weapons[n] } : null)
  const resolveArtisSet = (n) => (sets[n] ? { name: sets[n] } : null)

  assert.deepEqual(parseArtisSets('绝缘', resolveArtisSet), [{ name: '绝缘之旗印', num: 4 }])
  assert.deepEqual(parseArtisSets('2追忆2如雷', resolveArtisSet), [
    { name: '追忆之注连', num: 2 },
    { name: '如雷的盛怒', num: 2 },
  ])
  assert.equal(parseArtisSets('4追忆4如雷', resolveArtisSet), null)

  const ok = parseLoadoutMods(
    ['六命', '精5', '天赋101313', '90级', '专武', '2追忆2如雷'],
    '玛薇卡',
    { resolveWeapon, resolveArtisSet }
  )
  assert.deepEqual(ok.unknown, [])
  assert.deepEqual(ok.mods, {
    cons: 6,
    affix: 5,
    talent: [10, 13, 13],
    level: 90,
    weapon: '焚曜千阳',
    artis: [
      { name: '追忆之注连', num: 2 },
      { name: '如雷的盛怒', num: 2 },
    ],
  })

  const badTalent = parseLoadoutMods(['天赋91010'], '香菱', { resolveWeapon, resolveArtisSet })
  assert.equal(badTalent.mods.talent, undefined)
  assert.equal(badTalent.unknown.length, 1)
})

test('response parsers safely handle valid and malformed payloads', () => {
  assert.deepEqual(parseTips0('你的队伍20秒内造成总伤害123.4W，DPS为:'), {
    tm: '20',
    total: '123.4W',
  })
  assert.deepEqual(parseTips0(undefined), { tm: '', total: '' })

  const pie = parsePieData([
    { name: '香菱\n45.6W', label: { color: '#f00' } },
    { name: '班尼特\n12.3W', color: '#0f0' },
    { name: '雷神\n88.2W' },
    null,
  ])
  assert.deepEqual(pie.pieData, [
    { char: '雷神', damage: 88.2 },
    { char: '香菱', damage: 45.6 },
    { char: '班尼特', damage: 12.3 },
  ])
  assert.deepEqual(pie.pieColor, ['#888', '#f00', '#0f0'])

  assert.deepEqual(
    parseRechargeInfo([
      { recharge: '香菱共获取同色球8.24个，异色球4.66个，无色球1个', rate: '120%' },
      { recharge: '异常文案' },
    ]),
    { 香菱: { pct: '120%', same: 8.2, diff: 4.7 } }
  )

  let invalidAdvice = 0
  assert.deepEqual(
    parseAdviceDamages(
      [
        { content: '0.9s 钟离e爆发，暴击:5603,不暴击:2001,期望:4522' },
        { content: '1.2s 班尼特q' },
        { content: '2.0s 绽放，伤害：12345' },
        {},
      ],
      () => { invalidAdvice++ }
    ),
    [
      ['0.9', '钟离E爆发', '5603', '2001', '4522'],
      ['1.2', '班尼特Q', '-', '-', '-'],
      ['2.0', '绽放', '-', '-', '12345'],
    ]
  )
  assert.equal(invalidAdvice, 1)

  let invalidBuff = 0
  assert.deepEqual(
    parseBuffList([{ content: '1.0s 宗室-攻击力+20%' }, { content: '' }], () => { invalidBuff++ }),
    [['1.0', '宗室', '攻击力+20%']]
  )
  assert.equal(invalidBuff, 1)
})
