/**
 * uid => 服务器
 * @param {String} uid 查询 uid
 * @param {Boolean} teyvat 小助手格式，默认 false
 */
function getServer (uid, teyvat = false) {
  if (uid[0] === '5') return 'cn_qd01'
  if (uid[0] === '6') return teyvat ? 'us' : 'os_usa'
  if (uid[0] === '7') return teyvat ? 'eur' : 'os_euro'
  if (uid[0] === '8') return teyvat ? 'asia' : 'os_asia'
  if (uid[0] === '9') return teyvat ? 'hk' : 'os_cht'
  return 'cn_gf01'
}

export default getServer
