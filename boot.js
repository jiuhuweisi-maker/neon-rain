const query=new URLSearchParams(location.search)
if(query.get('classic') === '1')import('./main.js')
else import('./runner.js')
