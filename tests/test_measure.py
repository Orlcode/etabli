import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2.6, is_mobile=True, has_touch=True, accept_downloads=True)
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(700)
        async def wait():
            await pg.wait_for_timeout(250); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden"); await pg.wait_for_timeout(150)
        # fabrique une plaque 60x40x5 avec 4 trous Ø3 (jeu 0) et l'exporte en STL = « fichier téléchargé »
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("""(()=>{const E=window.__etabli; E.change(p=>{p.jeu=0; Object.assign(p.objects[0].p,{L:60,l:40,H:5,r:4}); p.objects[0].pos[2]=2.5;
          for (const [x,y] of [[-24,-14],[24,-14],[-24,14],[24,14]]) p.objects.push({id:crypto.randomUUID(),type:'cyl',name:'T',mode:'sub',p:{D:3,H:5,Di:0},pos:[x,y,2.5],rot:[0,0,0],useJeu:true});});})()""")
        await wait()
        await pg.click(".tab[data-tab='export']"); await pg.fill('#export-name','steampod_test')
        async with pg.expect_download() as d: await pg.click('#export-stl')
        dl=await d.value; await dl.save_as(f"{O}/steampod_test.stl")
        await pg.click('#back-btn'); await pg.wait_for_timeout(600)
        await pg.set_input_files('#file-input', f"{O}/steampod_test.stl"); await wait()
        R={'vol_perce': await pg.evaluate("window.__etabli.state.result.length")}
        # vise la paroi du fond du trou (24,14) : caméra au-dessus côté +Y
        await pg.click('#measure-btn')
        await pg.evaluate("""(()=>{const v=window.__etabli.viewer; v.target=[24,14-1.5,4]; v.theta=Math.PI/2; v.phi=0.75; v.dist=40; v.requestRender();})()""")
        await pg.wait_for_timeout(300)
        bx=await pg.locator('#view').bounding_box()
        await pg.mouse.click(bx['x']+bx['width']/2, bx['y']+bx['height']/2); await pg.wait_for_timeout(400)
        R['mesure']=await pg.text_content('#measure-text'); R['bouton']=await pg.text_content('#plug-btn')
        await pg.screenshot(path=f"{O}/8_mesure.png")
        await pg.click('#plug-btn'); await wait()
        R['bouchon']=await pg.evaluate("window.__etabli.state.project.objects.at(-1)")
        await pg.evaluate("(()=>{const v=window.__etabli.viewer; window.__etabli.select(null); v.frame();})()"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=f"{O}/9_bouche.png")
        # deuxième mesure : distance entre 2 points sur le dessus
        await pg.click('#measure-btn')
        await pg.evaluate("""(()=>{const v=window.__etabli.viewer; v.target=[0,0,5]; v.theta=-Math.PI/2; v.phi=1.45; v.dist=120; v.requestRender();})()"""); await pg.wait_for_timeout(300)
        await pg.mouse.click(bx['x']+bx['width']/2, bx['y']+bx['height']/2); await pg.wait_for_timeout(300)
        await pg.mouse.click(bx['x']+bx['width']/2+60, bx['y']+bx['height']/2); await pg.wait_for_timeout(300)
        R['distance']=await pg.text_content('#measure-text')
        from math import pi
        R['volume']=await pg.text_content('#infos')
        print(json.dumps(R, ensure_ascii=False, indent=1)); print('ERR', errs)
        await b.close()
asyncio.run(main())
