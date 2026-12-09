# Tests de la v0.10.1 : coller une forme sur la face d'une autre (assemblage) (Chrome, taille téléphone)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json, math, sys
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_v10_plat import tilted_box_stl, rot
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
near=lambda a,b,e=0.03: all(abs(x-y)<e for x,y in zip(a,b))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(200)
        async def scr(pt):  # point 3D → point à l'écran (pixels de la page)
            return await pg.evaluate(f"(()=>{{const v=window.__etabli.viewer; v.render(); const s=v.toScreen({pt}); const r=document.querySelector('#view').getBoundingClientRect(); return [r.left+s.x, r.top+s.y]}})()")
        obj=lambda i: pg.evaluate(f"window.__etabli.state.project.objects[{i}]")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'a',type:'box',name:'Boîte',mode:'add',part:0,p:{L:40,l:40,H:20,r:0,c:0,cb:0},pos:[0,0,10],rot:[0,0,0],useJeu:true},
          {id:'b',type:'cyl',name:'Poignée',mode:'add',part:0,p:{D:10,H:20,Di:0,c:0,cb:0},pos:[0,80,10],rot:[0,0,0],useJeu:true}]})""")
        await wait(); await pg.evaluate("window.__etabli.viewer.frame()")
        # 1) Coller le cylindre sur la face droite (+X) de la boîte, par un vrai toucher
        await pg.evaluate("window.__etabli.select('b'); window.__etabli.startSticking('b')")
        x,y=await scr([20,0,10]); await pg.mouse.click(x,y); await wait()
        B=await obj(1); R['B']=B
        ok['colle_up_X']= B.get('up')==[1,0,0]
        ok['colle_pos']= near(B['pos'],[20+10-0.05, 0, 10], 0.6) and abs(B['pos'][0]-(29.95))<0.02
        bb=await pg.evaluate("window.__etabli.state.resultBox"); ok['piece_X_max']= abs(bb['max'][0]-39.95)<0.02
        await pg.screenshot(path=f"{O}/v101_colle.png")
        # 2) Le cylindre change de longueur : son pied reste collé sur la face
        await pg.evaluate("window.__etabli.setParam('b','H',30)"); await wait()
        B=await obj(1); ok['taille_garde_contact']= abs(B['pos'][0]-34.95)<0.02
        # 3) Glisser au doigt : il suit la surface (vers le dessus de la boîte)
        await pg.evaluate("window.__etabli.select('b')")
        x0,y0=await scr([35,0,10]); x1,y1=await scr([20,8,5])
        await pg.evaluate(f"(()=>{{const e=window.__etabli; if(!e.dragStart({x0},{y0})) throw new Error('pas attrapé'); e.dragMove({x1},{y1}); e.dragEnd();}})()"); await wait()
        B=await obj(1); R['B_glisse']=B['pos']
        ok['glisse_face']= abs(B['pos'][0]-34.95)<0.05 and abs(B['pos'][1]-8)<0.5 and abs(B['pos'][2]-5)<0.5
        x1,y1=await scr([5,-5,20])
        await pg.evaluate(f"(()=>{{const e=window.__etabli; const s=e.viewer.toScreen(e.state.project.objects[1].pos); const r=document.querySelector('#view').getBoundingClientRect(); e.dragStart(r.left+s.x,r.top+s.y); e.dragMove({x1},{y1}); e.dragEnd();}})()"); await wait()
        B=await obj(1); R['B_dessus']=B
        ok['glisse_vers_dessus']= 'up' not in B and abs(B['pos'][2]-(20+15-0.05))<0.05 and abs(B['rot'][0])<0.01 and abs(B['rot'][1])<0.01
        await pg.click('#undo-btn'); await wait(); B=await obj(1); ok['annuler_glisse']= B.get('up')==[1,0,0]
        # 4) Texte collé sur la face avant (−Y) : il se lit de gauche à droite, puis tourne sur la face
        await pg.evaluate("""window.__etabli.change(p=>{p.objects.push({id:'t',type:'text',name:'Texte',mode:'add',part:0,p:{S:8,H:1},f:{txt:'AB',font:'classique',bold:true},pos:[0,-80,0.5],rot:[0,0,0],useJeu:true})})""")
        await wait(); await pg.evaluate("window.__etabli.startSticking('t')")
        x,y=await scr([0,-20,10]); await pg.mouse.click(x,y); await wait()
        T=await obj(2); R['T']=T
        sz=await pg.evaluate("(()=>{const b=window.__etabli.turnObjects([window.__etabli.state.project.objects[2]],[1,0,0,0,1,0,0,0,1]); return [b[0].max[0]-b[0].min[0], b[0].max[1]-b[0].min[1], b[0].max[2]-b[0].min[2]]})()")
        ok['texte_sur_face_avant']= T.get('up')==[0,-1,0] and abs(sz[1]-1)<0.05 and sz[0]>sz[2]
        ok['texte_contre_face']= abs(T['pos'][1]-(-20-0.5+0.05))<0.03
        await pg.evaluate("window.__etabli.spinOnFace(window.__etabli.state.project.objects[2],90)"); await wait()
        sz2=await pg.evaluate("(()=>{const b=window.__etabli.turnObjects([window.__etabli.state.project.objects[2]],[1,0,0,0,1,0,0,0,1]); return [b[0].max[0]-b[0].min[0], b[0].max[1]-b[0].min[1], b[0].max[2]-b[0].min[2]]})()")
        T2=await obj(2)
        ok['texte_tourne']= abs(sz2[0]-sz[2])<0.05 and abs(sz2[2]-sz[0])<0.05 and abs(T2['pos'][1]-T['pos'][1])<0.03
        # 5) Un trou collé sur le dessus : il s'enfonce, son haut affleure
        await pg.evaluate("""window.__etabli.change(p=>{p.objects.push({id:'h',type:'cyl',name:'Trou',mode:'sub',part:0,p:{D:5,H:8,Di:0,c:0,cb:0},pos:[0,-80,4],rot:[0,0,0],useJeu:true})})""")
        await wait(); vol0=await pg.evaluate("window.__etabli.state.result.length")
        await pg.evaluate("window.__etabli.startSticking('h')")
        x,y=await scr([-10,-5,20]); await pg.mouse.click(x,y); await wait()
        H=await obj(3); R['H']=H
        ok['trou_enfonce']= 'up' not in H and abs(H['pos'][2]-(20.02-4))<0.03 and abs(H['pos'][0]+10)<0.5
        # 6) Décoller le cylindre : il se remet droit
        await pg.evaluate("window.__etabli.unstick(window.__etabli.state.project.objects[1])"); await wait()
        B=await obj(1); ok['decoller']= 'up' not in B and abs(B['rot'][0])<0.01 and abs(B['rot'][1])<0.01
        # 7) Un groupe collé d'un coup garde sa forme
        await pg.evaluate("""window.__etabli.change(p=>{p.objects.push(
          {id:'g1',type:'box',name:'Socle',mode:'add',part:0,group:'G',p:{L:10,l:10,H:2,r:0,c:0,cb:0},pos:[-60,60,1],rot:[0,0,0],useJeu:true},
          {id:'g2',type:'cyl',name:'Tige',mode:'add',part:0,group:'G',p:{D:4,H:10,Di:0,c:0,cb:0},pos:[-60,60,7],rot:[0,0,0],useJeu:true})})""")
        await wait(); await pg.evaluate("window.__etabli.startSticking('g1')")
        x,y=await scr([20,-10,10]); await pg.mouse.click(x,y); await wait()
        g1=await obj(4); g2=await obj(5); R['G']=[g1['pos'],g2['pos']]
        ok['groupe']= g1.get('up')==[1,0,0] and g2.get('up')==[1,0,0] and abs(g1['pos'][0]-(20+1-0.05))<0.03 and abs(g2['pos'][0]-(20+2+5-0.05))<0.03 and abs(g1['pos'][1]-g2['pos'][1])<0.02
        await pg.screenshot(path=f"{O}/v101_assemblage.png")
        # 8) Sur un STL importé de travers : le cylindre se colle sur la face touchée
        stl=f"{O}/penche.stl"; tilted_box_stl(stl)
        await pg.click('#back-btn'); await pg.wait_for_timeout(500)
        await pg.set_input_files('#file-input', stl); await wait()
        await pg.evaluate("window.__etabli.addShape('cyl')"); await wait()
        cid=await pg.evaluate("window.__etabli.state.project.objects[1].id")
        await pg.evaluate("window.__etabli.change(p=>{p.objects[1].pos=[80,80,10]})"); await wait()
        await pg.evaluate("window.__etabli.viewer.frame()")
        await pg.evaluate(f"window.__etabli.startSticking('{cid}')")
        c=await scr("window.__etabli.state.project.objects[0].pos")
        await pg.mouse.click(c[0],c[1]); await wait()
        C=await obj(1); R['C']=C
        normals=[rot(v,0.5,0.7,0.3) for v in [(0,0,1),(0,0,-1),(1,0,0),(-1,0,0),(0,1,0),(0,-1,0)]]
        ok['stl_face']= 'up' in C and any(near(C['up'],n,0.002) for n in normals)
        await pg.screenshot(path=f"{O}/v101_stl.png")
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
