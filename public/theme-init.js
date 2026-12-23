try {
  var t = localStorage.getItem('td-theme')
  if (!t) t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  document.documentElement.dataset.theme = t
  document.documentElement.dataset.look =
    localStorage.getItem('td-look') === 'plain' ? 'plain' : 'ink'
  var l = localStorage.getItem('td-lang')
  if (l) document.documentElement.lang = l
} catch (e) {}
