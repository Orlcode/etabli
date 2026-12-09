# Tests de la v0.13 : vues rapides, vue en coupe, centrer sur la face (Chrome, taille téléphone)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json, math
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
# Nombre de pixels « intérieur de la matière » (rouge sombre de la coupe) dans la vue
RED = """(()=>{const v=window.__etabli.viewer; v.render(); const c=v.canvas; const t=document.createElement('canvas'); t.width=c.width; t.height=c.height;
  const x=t.getContext('2d'); x.drawImage(c,0,0); const d=x.getImageData(0,0,t.width,t.height).data; let n=0;
  for(let i=0;i<d.length;i+=4){ if(Math.abs(d[i]-140)<6&&Math.abs(d[i+1]-41)<6&&Math.abs(d[i+2]-36)<6) n++; } return n;})()"""

async def main():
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
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'a',type:'box',name:'Boîte',mode:'add',part:0,p:{L:60,l:40,H:20,r:0,c:0,cb:0},pos:[0,0,10],rot:[0,0,0],useJeu:true},
          {id:'h',type:'cyl',name:'Trou',mode:'sub',part:0,p:{D:10,H:10,Di:0,c:0,cb:0},pos:[0,0,10],rot:[0,0,0],useJeu:true}]})""")
        await wait()
        # 1) Vues rapides
        await pg.click('#views-btn'); ok['barre_vues']= await pg.locator('#views-bar').is_visible()
        await pg.click("[data-view='dessus']"); await pg.wait_for_timeout(200)
        v=await pg.evaluate("(()=>{const v=window.__etabli.viewer; return [v.theta,v.phi,v.eye()]})()")
        ok['vue_dessus']= v[1]>1.57 and abs(v[2][0])<0.5 and v[2][2]>50
        ok['barre_fermee']= not await pg.locator('#views-bar').is_visible()
        await pg.screenshot(path=f"{O}/v13_dessus.png")
        for name,th,ph in [('face',-math.pi/2,0),('droite',0,0),('gauche',math.pi,0),('arriere',math.pi/2,0)]:
            await pg.click('#views-btn'); await pg.click(f"[data-view='{name}']"); await pg.wait_for_timeout(100)
            v=await pg.evaluate("[window.__etabli.viewer.theta, window.__etabli.viewer.phi]")
            ok[f'vue_{name}']= abs(v[0]-th)<1e-6 and abs(v[1]-ph)<1e-6
        await pg.click('#views-btn'); await pg.click("[data-view='3d']")
        # Le toucher marche encore en vue de dessus (sélection de la boîte)
        await pg.click('#views-btn'); await pg.click("[data-view='dessus']"); await pg.wait_for_timeout(200)
        c=await pg.evaluate("(()=>{const e=window.__etabli; const s=e.viewer.toScreen([20,10,20]); const r=document.querySelector('#view').getBoundingClientRect(); return [r.left+s.x,r.top+s.y]})()")
        await pg.evaluate("window.__etabli.select(null)"); await pg.mouse.click(c[0],c[1]); await pg.wait_for_timeout(300)
        ok['toucher_vue_dessus']= await pg.evaluate("window.__etabli.state.selected")=='a'
        # 2) Vue en coupe : rien de rouge sans coupe, du rouge (intérieur) avec
        await pg.click('#views-btn'); await pg.click("[data-view='face']"); await pg.wait_for_timeout(200)
        r0=await pg.evaluate(RED)
        await pg.click('#more-btn'); await pg.click('#section-btn'); await pg.wait_for_timeout(200)
        ok['carte_coupe']= await pg.locator('#section-card').is_visible()
        await pg.click("#section-axis [data-axis='1']"); await pg.wait_for_timeout(200)
        clip=await pg.evaluate("window.__etabli.viewer.clip"); R['clip']=clip
        ok['plan_Y_milieu']= clip[:3]==[0,-1,0] and abs(clip[3])<0.01  # côté tourné vers toi (avant) enlevé
        r1=await pg.evaluate(RED); R['rouge']=[r0,r1]
        ok['interieur_visible']= r0==0 and r1>200
        await pg.screenshot(path=f"{O}/v13_coupe.png")
        await pg.click('#section-flip'); clip=await pg.evaluate("window.__etabli.viewer.clip"); ok['autre_cote']= clip[1]==1
        await pg.locator('#section-range').fill('900'); await pg.wait_for_timeout(100)
        clip=await pg.evaluate("window.__etabli.viewer.clip"); ok['curseur']= abs(clip[3]-(-20+40*0.9))<0.05
        ok['piece_intacte']= await pg.evaluate("window.__etabli.state.project.objects.length")==2
        await pg.click('#section-close'); clip=await pg.evaluate("window.__etabli.viewer.clip"); ok['coupe_finie']= clip==[0,0,0,0]
        # 3) Centrer sur la face : cylindre collé de côté (+X) au mauvais endroit
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[p.objects[0],
          {id:'c',type:'cyl',name:'Bouton',mode:'add',part:0,p:{D:6,H:5,Di:0,c:0,cb:0},pos:[32.45,12,4],rot:[0,90,0],useJeu:true,up:[1,0,0]},
          {id:'d',type:'box',name:'Cale',mode:'add',part:0,p:{L:10,l:10,H:4,r:0,c:0,cb:0},pos:[18,12,21.95],rot:[0,0,0],useJeu:true}]})""")
        await wait()
        await pg.evaluate("window.__etabli.centerOnFace(window.__etabli.state.project.objects[1])"); await wait()
        C=await pg.evaluate("window.__etabli.state.project.objects[1]"); R['C']=C
        ok['centre_cote']= abs(C['pos'][1])<0.05 and abs(C['pos'][2]-10)<0.05 and abs(C['pos'][0]-32.45)<0.05 and C['up']==[1,0,0]
        await pg.evaluate("window.__etabli.centerOnFace(window.__etabli.state.project.objects[2])"); await wait()
        D=await pg.evaluate("window.__etabli.state.project.objects[2]"); R['D']=D
        ok['centre_dessus']= abs(D['pos'][0])<0.05 and abs(D['pos'][1])<0.05 and abs(D['pos'][2]-21.95)<0.05
        await pg.evaluate("window.__etabli.select('c')"); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        ok['bouton_centrer']= await pg.locator("#dims-form button", has_text="Centrer sur la face").count()==1
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
