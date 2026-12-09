# Tests de la v0.15 : texte enroulé autour d'un cylindre (Chrome, taille téléphone)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json, math
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
# Rayon (distance à l'axe Z) et angle de chaque sommet de la forme n° i
POLAR = """(i)=>{const e=window.__etabli; const p=e.shapeOf(e.state.project.objects[i]).poly.pos; let rmin=1e9,rmax=0,amin=9,amax=-9;
  for(let k=0;k<p.length;k+=3){const r=Math.hypot(p[k],p[k+1]); const a=Math.atan2(p[k],-p[k+1]); rmin=Math.min(rmin,r); rmax=Math.max(rmax,r); amin=Math.min(amin,a); amax=Math.max(amax,a);}
  return [rmin,rmax,amin,amax];}"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=120000); await pg.wait_for_timeout(200)
        async def scr(pt):
            return await pg.evaluate(f"(()=>{{const v=window.__etabli.viewer; v.render(); const s=v.toScreen({pt}); const r=document.querySelector('#view').getBoundingClientRect(); return [r.left+s.x, r.top+s.y]}})()")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'c',type:'cyl',name:'Tasse',mode:'add',part:0,p:{D:60,H:50,Di:0,c:0,cb:0},pos:[0,0,25],rot:[0,0,0],useJeu:true},
          {id:'t',type:'text',name:'Texte',mode:'add',part:0,p:{S:10,H:1},f:{txt:'TASSE ROUGE',font:'classique',bold:true},pos:[0,-80,0.5],rot:[0,0,0],useJeu:true}]})""")
        await wait(); await pg.evaluate("window.__etabli.viewer.frame(); window.__etabli.startSticking('t')")
        x,y=await scr([0,-30,25]); await pg.mouse.click(x,y); await wait()
        flatw=await pg.evaluate("(()=>{const e=window.__etabli; const p=e.shapeOf(e.state.project.objects[1]).poly; return p.max[0]-p.min[0]})()")
        R['largeur_plate']=flatw
        # Choix « Enrouler » dans l'onglet Cotes
        await pg.evaluate("window.__etabli.select('t')"); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        await pg.locator("#dims-form label.field", has_text="Suivre la surface").locator("select").select_option('roll'); await wait()
        T=await pg.evaluate("window.__etabli.state.project.objects[1]"); R['roll']=T.get('roll')
        ok['cylindre_mesure']= T.get('roll') is not None and abs(T['roll']['R']-30)<0.2 and abs(abs(T['roll']['a'][2])-1)<1e-3
        pol=await pg.evaluate(f"({POLAR})(1)"); R['polaire']=pol
        ok['rayons']= abs(pol[0]-(30-0.4))<0.05 and abs(pol[1]-31)<0.1
        arc=(pol[3]-pol[2])*30
        ok['longueur_gardee']= abs(arc-flatw)/flatw < 0.03
        bb=await pg.evaluate("window.__etabli.state.resultBox"); ok['piece_ronde']= abs(bb['min'][1]+31)<0.1 and bb['max'][0]-bb['min'][0] < 62.1
        await pg.evaluate("window.__etabli.viewer.setView('face')"); await pg.screenshot(path=f"{O}/v15_enroule.png")
        R['ouvertes']=await pg.evaluate("window.__etabli.computeUnion().then(()=>window.__etabli.state.lastOpen)")
        ok['presque_etanche']= R['ouvertes']<=24  # quelques arêtes de quelques millièmes de mm là où deux lettres se touchent sur la surface (signalées à l'export)
        # Change la taille du texte : il reste enroulé, collé à la surface
        await pg.evaluate("window.__etabli.setParam('t','S',12)"); await wait()
        pol2=await pg.evaluate(f"({POLAR})(1)"); ok['taille_change']= abs(pol2[0]-(30-0.4))<0.05 and abs(pol2[1]-31)<0.1 and (pol2[3]-pol2[2])>(pol[3]-pol[2])
        # Gravé de 0,6 mm
        await pg.evaluate("window.__etabli.change(p=>{const t=p.objects[1]; t.mode='sub'; t.p.H=0.6; t.p.S=10; t.pos[1]=-29.72})"); await wait()
        pol3=await pg.evaluate(f"({POLAR})(1)"); R['grave']=pol3
        ok['grave']= abs(pol3[0]-(30-0.6))<0.1 and abs(pol3[1]-(30+0.4))<0.05
        v=await pg.evaluate("(()=>{const t=window.__etabli.state.result; let v=0; for(let i=0;i<t.length;i+=9){v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);} return Math.abs(v/6)})()")
        ok['volume_baisse']= v < math.pi*900*50*0.999
        # Retour à plat
        await pg.evaluate("window.__etabli.setFollow(window.__etabli.state.project.objects[1],'flat')"); await wait()
        ok['retour_plat']= 'roll' not in await pg.evaluate("window.__etabli.state.project.objects[1]")
        # Pas de cylindre dessous (face plate d'un pavé) : refusé
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'a',type:'box',name:'Boîte',mode:'add',part:0,p:{L:60,l:40,H:20,r:0,c:0,cb:0},pos:[0,0,10],rot:[0,0,0],useJeu:true},
          {id:'t',type:'text',name:'Texte',mode:'add',part:0,p:{S:8,H:1},f:{txt:'AB',font:'classique',bold:true},pos:[0,0,20.45],rot:[0,0,0],useJeu:true}]})""")
        await wait(); await pg.evaluate("window.__etabli.setFollow(window.__etabli.state.project.objects[1],'roll')"); await wait()
        ok['refuse_sans_cylindre']= 'roll' not in await pg.evaluate("window.__etabli.state.project.objects[1]")
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
