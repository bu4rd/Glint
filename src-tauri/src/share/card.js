(function(){
  var tracks=__TRACKS__;
  var card=document.querySelector('.card'),audio=document.getElementById('audio'),prog=document.getElementById('prog');
  var rows=[].slice.call(document.querySelectorAll('.list li')),cur=-1,PREVIEW=30;
  var playable=function(i){return tracks[i]&&(tracks[i].kind==='youtube'||tracks[i].kind==='soundcloud')};
  function pick(i){for(var k=0;k<tracks.length;k++){var j=(i+k)%tracks.length;if(playable(j))return j}return -1}
  function play(i){i=pick(i);if(i<0)return;cur=i;rows.forEach(function(r,k){r.classList.toggle('on',k===i)});
    audio.src='__BASE__/stream/'+encodeURIComponent(tracks[i].id);audio.play().catch(function(){});
    if(rows[i])rows[i].scrollIntoView({block:'nearest',behavior:'smooth'})}
  document.getElementById('play').onclick=function(){if(cur<0)return play(0);audio.paused?audio.play():audio.pause()};
  var p=document.getElementById('prev'),n=document.getElementById('next');
  if(p)p.onclick=function(){play(Math.max(0,cur-1))};if(n)n.onclick=function(){play(cur+1)};
  rows.forEach(function(r,k){r.onclick=function(){k===cur&&!audio.paused?audio.pause():play(k)}});
  audio.onplay=function(){card.classList.add('playing')};audio.onpause=function(){card.classList.remove('playing')};
  audio.ontimeupdate=function(){prog.style.width=Math.min(100,audio.currentTime/PREVIEW*100)+'%';if(audio.currentTime>=PREVIEW){audio.pause();if(tracks.length>1)play(cur+1)}};
  audio.onended=function(){if(tracks.length>1)play(cur+1)};
  var menu=document.getElementById('menu');
  document.getElementById('more').onclick=function(){menu.hidden=false};document.getElementById('close').onclick=function(){menu.hidden=true};
  document.getElementById('copy').onclick=function(){navigator.clipboard.writeText('__BASE__/p/__ID__').then(function(){document.getElementById('copied').textContent='Copied!'})};
})();
