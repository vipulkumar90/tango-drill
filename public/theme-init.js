try {
  var t = localStorage.getItem('td-theme')
  if (!t) t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  document.documentElement.dataset.theme = t
  document.documentElement.dataset.look =
    localStorage.getItem('td-look') === 'plain' ? 'plain' : 'ink'
  var l = localStorage.getItem('td-lang')
  if (l) document.documentElement.lang = l
} catch (e) {}
// Right after a deploy a build file can be missing for a moment and the page would stay blank: try again for about a minute.
addEventListener(
  'error',
  function (e) {
    var u = e.target && (e.target.src || e.target.href)
    if (!u || u.indexOf('/assets/index-') < 0 || !navigator.onLine) return
    try {
      var n = JSON.parse(sessionStorage.getItem('td-retry') || '[0,0]')
      if (Date.now() - n[1] > 120000) n[0] = 0
      var wait = [3000, 10000, 20000, 30000][n[0]]
      if (!wait) return
      sessionStorage.setItem('td-retry', JSON.stringify([n[0] + 1, Date.now()]))
      setTimeout(function () {
        location.reload()
      }, wait)
    } catch (e) {}
  },
  true,
)
