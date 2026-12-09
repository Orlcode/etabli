import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"); FONT="/usr/share/fonts/truetype/google-fonts/ofl/comicrelief/ComicRelief-Bold.ttf"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2.6, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(200)
        vol = lambda: pg.evaluate("(()=>{const t=window.__etabli.state.result;let v=0;for(let i=0;i<t.length;i+=9){v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);}return +(Math.abs(v)/6).toFixed(1)})()")
        R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        # 1) police importée
        await pg.click('.settings summary'); await pg.set_input_files('#font-input', FONT); await pg.wait_for_timeout(800)
        R['polices']=await pg.locator('#font-list .font-row').all_text_contents()
        await pg.screenshot(path=f"{O}/1_polices.png", full_page=True)
        await pg.click('#new-btn'); await wait()
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='text']"); await wait()
        w_classique=await pg.evaluate("window.__etabli.state.resultBox.size[0]")
        opts=await pg.locator('#dims-form select').first.locator('option').all_text_contents(); R['options_police']=opts
        key=await pg.evaluate("[...document.querySelector('#dims-form select').options].find(o=>o.text.includes('importée')).value")
        await pg.locator('#dims-form select').first.select_option(key); await wait()
        R['texte_police_importee']=await pg.evaluate("(()=>{const s=window.__etabli.state;const o=s.project.objects.find(o=>o.type==='text');return {font:o.f.font, size:s.resultBox.size.map(v=>+v.toFixed(2))}})()")
        R['largeur_change']=w_classique
        # rechargement : la police doit revenir
        await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.locator('.project .meta').first.click(); await wait()
        R['apres_reload']=await pg.evaluate("window.__etabli.state.resultBox.size.map(v=>+v.toFixed(2))")
        # 2) couleur libre
        await pg.locator('#obj-list .obj').first.click() if False else None
        await pg.evaluate("window.__etabli.select(window.__etabli.state.project.objects[0].id)"); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(200)
        await pg.locator('#dims-form .color-picker').first.evaluate("e=>{e.value='#12ab34'; e.dispatchEvent(new Event('change'))}"); await wait()
        R['couleur_libre']=await pg.evaluate("[window.__etabli.state.project.objects[0].part, window.__etabli.state.parts.map(p=>p.part)]")
        await pg.locator('#dims-form .swatch').nth(7).click(); await wait()
        R['couleur_jaune']=await pg.evaluate("window.__etabli.state.project.objects[0].part")
        await pg.click(".tab[data-tab='export']")
        async with pg.expect_download() as d: await pg.click('#export-3mf')
        dl=await d.value; await dl.save_as(f"{O}/couleurs.3mf")
        # 3) remplissage d'une encoche
        await pg.click('#back-btn'); await pg.wait_for_timeout(600)
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[{id:'c1',type:'cyl',name:'Corps',mode:'add',part:0,p:{D:40,H:20,Di:0,c:0,cb:0},pos:[0,0,10],rot:[0,0,0],useJeu:true},{id:'n1',type:'box',name:'Encoche',mode:'sub',part:0,useJeu:false,p:{L:8,l:12,H:6,r:0,c:0,cb:0},pos:[0,-18,3],rot:[0,0,0]}]})""")
        await wait(); R['entaille']=await vol()
        await pg.evaluate("""window.__etabli.change(p=>{p.objects.push({id:'f1',type:'box',name:'Remplissage 1',mode:'add',part:0,clip:true,p:{L:12,l:14,H:8,r:0,c:0,cb:0},pos:[0,-17,4],rot:[0,0,0],useJeu:true})})""")
        await wait(); R['rempli']=await vol()
        await pg.evaluate("""window.__etabli.change(p=>{delete p.objects[2].clip})"""); await wait(); R['sans_rognage']=await vol()
        await pg.evaluate("""window.__etabli.change(p=>{p.objects[2].clip=true})"""); await wait()
        await pg.evaluate("(()=>{const v=window.__etabli.viewer; v.target=[0,-15,3]; v.theta=-Math.PI/2; v.phi=0.2; v.dist=70; v.requestRender();})()"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=f"{O}/2_remplissage.png")
        # 4) panneau réglable
        h0=await pg.evaluate("document.querySelector('.view-wrap').getBoundingClientRect().height")
        g=await pg.locator('#resizer').bounding_box()
        await pg.mouse.move(g['x']+g['width']/2, g['y']+g['height']/2); await pg.mouse.down(); await pg.mouse.move(g['x']+g['width']/2, g['y']+250, steps=8); await pg.mouse.up(); await pg.wait_for_timeout(300)
        h1=await pg.evaluate("document.querySelector('.view-wrap').getBoundingClientRect().height")
        await pg.click('#fold-btn'); await pg.wait_for_timeout(300)
        h2=await pg.evaluate("document.querySelector('.view-wrap').getBoundingClientRect().height")
        await pg.screenshot(path=f"{O}/3_replie.png")
        await pg.click('#fold-btn'); await pg.wait_for_timeout(300)
        R['vue_h']=[round(h0),round(h1),round(h2)]
        await pg.reload(); await pg.wait_for_timeout(900); await pg.locator('.project .meta').first.click(); await wait()
        R['vue_h_memorisee']=round(await pg.evaluate("document.querySelector('.view-wrap').getBoundingClientRect().height"))
        print(json.dumps(R, ensure_ascii=False, indent=1)); print('ERR', errs)
        await b.close()
    import zipfile,re
    m=zipfile.ZipFile(f"{O}/couleurs.3mf").read('3D/3dmodel.model').decode(); print('3MF couleurs:', re.findall(r'<base name="([^"]+)" displaycolor="([^"]+)"', m))
asyncio.run(main())
