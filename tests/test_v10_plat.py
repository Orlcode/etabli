# Tests de la v0.10 : vue en transparence + « Poser à plat » sur une face touchée (Chrome, taille téléphone)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json, math, struct
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")

def rot(v, ax, ay, az):
    x,y,z=v
    c,s=math.cos(ax),math.sin(ax); y,z=y*c-z*s, y*s+z*c
    c,s=math.cos(ay),math.sin(ay); x,z=x*c+z*s, -x*s+z*c
    c,s=math.cos(az),math.sin(az); x,y=x*c-y*s, x*s+y*c
    return (x,y,z)

def tilted_box_stl(path, L=30, W=20, H=10, angles=(0.5,0.7,0.3)):
    # Pavé 30 × 20 × 10 penché dans tous les sens : un « STL importé de travers »
    v=[(sx*L/2, sy*W/2, sz*H/2) for sx in (-1,1) for sy in (-1,1) for sz in (-1,1)]
    idx=lambda sx,sy,sz: (sx>0)*4+(sy>0)*2+(sz>0)
    faces=[]
    for a in range(3):
        for s in (-1,1):
            q=[]
            for (u,w) in ((-1,-1),(1,-1),(1,1),(-1,1)):
                c=[0,0,0]; c[a]=s; c[(a+1)%3]=u; c[(a+2)%3]=w; q.append(idx(*c))
            if s<0: q=q[::-1]
            faces += [(q[0],q[1],q[2]),(q[0],q[2],q[3])]
    pts=[rot(p,*angles) for p in v]
    pts=[(x+5,y-3,z+30) for (x,y,z) in pts]
    with open(path,'wb') as f:
        f.write(b'\0'*80); f.write(struct.pack('<I',len(faces)))
        for t in faces:
            f.write(struct.pack('<3f',0,0,0))
            for i in t: f.write(struct.pack('<3f',*pts[i]))
            f.write(b'\0\0')

# Surface des triangles posés sur le plateau (Z ≈ 0)
BOTTOM = """(()=>{const t=window.__etabli.state.result; let s=0;
  for(let i=0;i<t.length;i+=9){ if(Math.abs(t[i+2])<0.02&&Math.abs(t[i+5])<0.02&&Math.abs(t[i+8])<0.02){
    const ux=t[i+3]-t[i],uy=t[i+4]-t[i+1],vx=t[i+6]-t[i],vy=t[i+7]-t[i+1]; s+=Math.abs(ux*vy-uy*vx)/2;}}
  return s;})()"""

async def main():
    stl=f"{O}/penche.stl"; tilted_box_stl(stl)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(200)
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.set_input_files('#file-input', stl); await wait()
        box=lambda: pg.evaluate("(()=>{const b=window.__etabli.state.resultBox; return {min:b.min,size:b.size}})()")
        R['avant']=await box()
        # Vue en transparence
        await pg.click('#more-btn'); await pg.click('#xray-btn'); await pg.wait_for_timeout(300)
        ok['xray_on']= await pg.evaluate("window.__etabli.viewer.xray===true && document.querySelector('#xray-btn').classList.contains('active')")
        await pg.screenshot(path=f"{O}/v10_xray.png")
        # Toucher le centre de la vue (la pièce y est) en mode « Poser à plat »
        await pg.click('#more-btn'); await pg.click('#flat-btn'); await pg.wait_for_timeout(200)
        c=await pg.evaluate("(()=>{const r=document.querySelector('#view').getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]})()")
        await pg.mouse.click(c[0], c[1]); await pg.wait_for_timeout(300)
        ok['carte']= await pg.evaluate("!document.querySelector('#flat-card').hidden")
        R['n']=await pg.evaluate("window.__etabli.state.flatPick && window.__etabli.state.flatPick.n")
        await pg.screenshot(path=f"{O}/v10_face.png")
        await pg.click('#flat-all'); await wait()
        a=await box(); R['apres']=a
        dims=sorted(a['size']); ok['dims_30_20_10']= all(abs(x-y)<0.06 for x,y in zip(dims,[10,20,30]))  # remise droite : bord le long de X / Y
        ok['face_au_sol']= abs(await pg.evaluate(BOTTOM) - {10:600,20:300,30:200}.get(round(a['size'][2]),-1))<1
        ok['sur_plateau']= abs(a['min'][2])<0.02
        ok['mode_fini']= await pg.evaluate("!window.__etabli.state.flatting && document.querySelector('#flat-card').hidden")
        await pg.screenshot(path=f"{O}/v10_plat.png")
        # Annuler revient à la pièce penchée
        await pg.click('#undo-btn'); await wait(); u=await box(); ok['annuler']= abs(u['size'][2]-R['avant']['size'][2])<0.01
        await pg.click('#redo-btn'); await wait()
        # Chaque face, touchée directement (normale imposée) : 6 orientations
        good=0
        normals=[rot(v,0.5,0.7,0.3) for v in [(0,0,1),(0,0,-1),(1,0,0),(-1,0,0),(0,1,0),(0,-1,0)]]
        await pg.click('#undo-btn'); await wait()  # pièce penchée d'origine
        for n in [list(v) for v in normals]:
            await pg.evaluate(f"(()=>{{const e=window.__etabli; e.state.flatPick={{n:{n},owner:null}}; e.layFlat('all');}})()"); await wait()
            a=await box(); h=a['size'][2]
            if min(abs(h-x) for x in (10,20,30))<0.06 and abs(a['min'][2])<0.02 and abs(await pg.evaluate(BOTTOM)-{10:600,20:300,30:200}[round(h)])<1: good+=1
            await pg.click('#undo-btn'); await wait()
        ok['six_faces']= good==6
        # Pièce de plusieurs formes : « Seulement cette forme » ne tourne qu'elle
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'a',type:'box',name:'A',mode:'add',part:0,p:{L:40,l:20,H:10,r:0,c:0,cb:0},pos:[0,0,5],rot:[0,0,0],useJeu:true},
          {id:'b',type:'cyl',name:'B',mode:'add',part:0,p:{D:10,H:30,Di:0,c:0,cb:0},pos:[60,0,15],rot:[0,0,0],useJeu:true},
          {id:'h',type:'cyl',name:'Trou',mode:'sub',part:0,p:{D:5,H:12,Di:0,c:0,cb:0},pos:[0,0,5],rot:[0,0,0],useJeu:true}]})""")
        await wait()
        await pg.evaluate("(()=>{const e=window.__etabli; e.state.flatPick={n:[1,0,0],owner:'b'}; e.layFlat('one');})()"); await wait()
        objs=await pg.evaluate("window.__etabli.state.project.objects.map(o=>({id:o.id,pos:o.pos,rot:o.rot}))")
        R['objs']=objs
        bb=objs[1]
        ok['B_couche']= abs(abs(bb['rot'][1])-90)<0.01 or abs(abs(bb['rot'][0])-90)<0.01
        ok['B_sur_plateau']= abs(bb['pos'][2]-5)<0.02
        ok['A_fixe']= objs[0]['pos']==[0,0,5] and objs[0]['rot']==[0,0,0]
        # Toute la pièce sur le côté : le trou suit le pavé
        await pg.evaluate("(()=>{const e=window.__etabli; e.state.flatPick={n:[0,-1,0],owner:'a'}; e.layFlat('all');})()"); await wait()
        objs=await pg.evaluate("window.__etabli.state.project.objects.map(o=>({id:o.id,pos:o.pos,rot:o.rot}))")
        ok['trou_suit']= abs(objs[0]['pos'][0]-objs[2]['pos'][0])<0.02 and abs(objs[0]['pos'][2]-objs[2]['pos'][2])<0.02
        a=await box(); ok['piece_sur_plateau']=abs(a['min'][2])<0.02
        # Modèle : refusé tant qu'il n'est pas détaché
        await pg.click('#back-btn'); await pg.wait_for_timeout(500)
        await pg.evaluate("window.__etabli.newFromTemplate('plaque')"); await wait()
        before=await pg.evaluate("JSON.stringify(window.__etabli.state.project.objects)")
        await pg.evaluate("(()=>{const e=window.__etabli; e.state.flatPick={n:[1,0,0],owner:null}; e.layFlat('all');})()"); await wait()
        ok['modele_refuse']= before==await pg.evaluate("JSON.stringify(window.__etabli.state.project.objects)")
        await pg.click('#more-btn'); await pg.click('#xray-btn'); await pg.wait_for_timeout(200)
        ok['xray_off']= await pg.evaluate("window.__etabli.viewer.xray===false")
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
if __name__ == '__main__': asyncio.run(main())
