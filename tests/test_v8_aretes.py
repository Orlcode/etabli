# v0.8 point 4 : chanfreins / congés sur arêtes choisies
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(200)
        vol = lambda: pg.evaluate("(()=>{const t=window.__etabli.state.result;let v=0;for(let i=0;i<t.length;i+=9){v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);}return +(Math.abs(v)/6).toFixed(1)})()")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[{id:'a',type:'box',name:'Bloc',mode:'add',part:0,p:{L:40,l:30,H:20,r:0,c:0,cb:0},pos:[0,0,10],rot:[0,0,0],useJeu:true}]; window.__etabli.state.selected='a'})""")
        await wait(); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        sec=pg.locator('#dims-form .section', has_text='Arêtes choisies')
        await sec.locator('.edge-btn').first.scroll_into_view_if_needed()
        # touche « Dessus · avant » (taille 2 par défaut)
        await sec.locator('.edge-row', has_text='Dessus').locator('.edge-btn', has_text='avant').click(); await wait()
        v1=await vol(); R['une_arete']=v1; ok['une_arete_chanfrein']= abs(v1-(24000-2*40))<0.5     # triangle 2x2/2 = 2 mm² × 40
        # taille 4
        i=sec.locator('.row-line', has_text='Taille').locator('input'); await i.fill('4'); await i.press('Enter'); await wait()
        v2=await vol(); ok['taille_4']= abs(v2-(24000-8*40))<0.5
        # congé
        await sec.locator('select').select_option('fillet'); await wait()
        v3=await vol(); R['conge']=v3; ok['conge']= abs(v3-(24000-(1-3.14159265/4)*16*40))<2
        # toutes les arêtes
        await sec.locator('button', has_text='Tout cocher').click(); await wait()
        v4=await vol(); R['toutes']=v4; ok['toutes_conge']= 22000<v4<v3
        R['liste']=await pg.locator('#obj-list .obj').first.text_content(); ok['liste_conges']='congés ×12' in R['liste']
        await pg.screenshot(path=f"{O}/v8_aretes.png")
        sz=await pg.evaluate("window.__etabli.state.resultBox.size.map(v=>+v.toFixed(2))"); ok['taille_inchangee']= sz==[40,30,20]
        # trop grand : refusé
        i=sec.locator('.row-line', has_text='Taille').locator('input'); await i.fill('30'); await i.press('Enter'); await pg.wait_for_timeout(300)
        ok['trop_grand_refuse']= 'trop grande' in (await pg.text_content('#toast')) and abs(await vol()-v4)<0.5
        await sec.locator('button', has_text='Aucune').click(); await wait(); ok['aucune']= await vol()==24000
        # annuler : retour aux congés
        await pg.click('#undo-btn'); await wait(); ok['annuler']= abs(await vol()-v4)<0.5
        # recharger : conservé
        await pg.wait_for_timeout(1500); await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.locator('.project .meta').first.click(); await wait()
        ok['reload']= abs(await vol()-v4)<0.5
        R['ok']=ok; R['tous_ok']=all(ok.values()); print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
