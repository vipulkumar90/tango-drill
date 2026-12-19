try {
  var t = localStorage.getItem('td-theme')
  if (!t) t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  document.documentElement.dataset.theme = t
  var l = localStorage.getItem('td-lang')
  if (l) document.documentElement.lang = l
} catch (e) {}
