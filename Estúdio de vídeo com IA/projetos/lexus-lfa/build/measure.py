import json, re, subprocess, shutil, os

HF = r"C:\Users\Hugo Pierre\Jarvis\Estúdio de vídeo com IA\projetos\lexus-lfa\hf"
src = open(os.path.join(HF, "index.html"), encoding="utf-8").read()

probe = """
<script>
(async function(){
  try{
    await document.fonts.ready;
    await new Promise(r=>setTimeout(r,600));
    var tl = window.__timelines['main'];
    function meas(t){
      tl.seek(t); tl.pause();
      var visShots=[].slice.call(document.querySelectorAll('.shot')).filter(function(s){return getComputedStyle(s).visibility!=='hidden';}).map(function(s){return s.id;});
      var visCaps=[].slice.call(document.querySelectorAll('.cap')).filter(function(c){return parseFloat(getComputedStyle(c).opacity)>0.5;}).map(function(c){return c.id;});
      var out={t:t,visShots:visShots,visCaps:visCaps,offframe:[],clipped:[]};
      [].slice.call(document.querySelectorAll('.shot')).forEach(function(s){
        if(getComputedStyle(s).visibility==='hidden') return;
        [].slice.call(s.querySelectorAll('.hero-el,.lbl,.od')).forEach(function(e){
          var r=e.getBoundingClientRect();
          if(r.width<1||r.height<1) return;
          if(r.top<-2||r.bottom>1922||r.left<-2||r.right>1082) out.offframe.push(e.id+':'+Math.round(r.left)+','+Math.round(r.top)+','+Math.round(r.right)+','+Math.round(r.bottom));
        });
      });
      [].slice.call(document.querySelectorAll('.od-col')).forEach(function(c){
        if(c.scrollWidth>c.clientWidth+1) out.clipped.push(c.parentNode.parentNode.id+':'+c.scrollWidth+'>'+c.clientWidth);
      });
      return out;
    }
    var res=[1,6.5,13.2,19.3,31.7,37.4,40.5].map(meas);
    var badCaps=[].slice.call(document.querySelectorAll('.cap')).map(function(c){
      var r=c.getBoundingClientRect(); var i=c.querySelector('.cap-in').getBoundingClientRect();
      return {id:c.id,h:Math.round(i.height),w:Math.round(i.width),fits:(i.height<=r.height+2 && i.width<=r.width+2)};
    }).filter(function(b){return !b.fits;});
    var d=document.createElement('div'); d.id='MEAS';
    d.textContent=JSON.stringify({res:res,badCaps:badCaps});
    document.body.appendChild(d);
  }catch(e){
    var d=document.createElement('div'); d.id='MEAS'; d.textContent='ERR '+e.message; document.body.appendChild(d);
  }
})();
</script>
"""

out = src.replace("</body>", probe + "</body>")
open(os.path.join(HF, "measure.html"), "w", encoding="utf-8").write(out)

chrome = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
url = "file:///" + os.path.join(HF, "measure.html").replace("\\", "/")
r = subprocess.run([chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--dump-dom",
                    "--virtual-time-budget=20000", "--window-size=1080,1920", url],
                   capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=120)
m = re.search(r'<div id="MEAS">(.*?)</div>', r.stdout, re.S)
if not m:
    print("NO MEAS", r.stdout[-500:].encode('ascii', 'ignore').decode())
else:
    data = json.loads(m.group(1))
    for x in data["res"]:
        print(x["t"], "shots", x["visShots"], "caps", x["visCaps"], "off", x["offframe"][:4], "clip", x["clipped"][:4])
    print("badCaps", data["badCaps"][:6])
