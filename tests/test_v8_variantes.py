# Tests de la v0.8 : variantes (jeux de valeurs des cotes nommées)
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
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(200)
        size = lambda: pg.evaluate("window.__etabli.state.resultBox.size.map(v=>+v.toFixed(2))")
        st = lambda: pg.evaluate("(()=>{const p=window.__etabli.state.project;return {vars:p.vars,variants:p.variants}})()")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await pg.click(".tab[data-tab='tools']")
        R['aide_sans_cotes']=await pg.locator('#vars-box .variants .hint').text_content(); ok['aide_sans_cotes']='cotes nommées' in R['aide_sans_cotes']
        # cotes nommées larg=40, haut=10 ; le pavé les utilise
        await pg.evaluate("""window.__etabli.change(p=>{p.vars=[{name:'larg',value:40},{name:'haut',value:10}]; p.objects[0].ex={'p.L':'=larg','p.H':'=haut'}})"""); await wait()
        await pg.click(".tab[data-tab='tools']")
        ok['taille_depart']= (await size())[0]==40 and (await size())[2]==10
        async def save(name):
            i=pg.locator('#vars-box input[aria-label="Nom de la variante"]'); await i.fill(name); await pg.locator('#vars-box button[aria-label="Enregistrer la variante"]').click(); await pg.wait_for_timeout(300)
        await save('petit')
        # changer les valeurs puis enregistrer « grand »
        await pg.evaluate("window.__etabli.change(p=>{p.vars[0].value=80;p.vars[1].value=25})"); await wait()
        await pg.click(".tab[data-tab='tools']")
        await save('grand')
        s=await st(); R['variantes']=s['variants']
        ok['deux_variantes']= [v['name'] for v in s['variants']]==['petit','grand'] and s['variants'][0]['values']=={'larg':40,'haut':10}
        ok['grand_actif']= 'on' in (await pg.locator('.variant-btn', has_text='grand').get_attribute('class'))
        # appliquer « petit »
        await pg.locator('.variant-btn', has_text='petit').click(); await wait()
        sz=await size(); R['apres_petit']=sz; ok['appliquer_petit']= sz[0]==40 and sz[2]==10
        ok['petit_actif']= 'on' in (await pg.locator('.variant-btn', has_text='petit').get_attribute('class'))
        await pg.screenshot(path=f"{O}/v8_var_variantes.png", full_page=True)
        # annuler : retour à grand
        await pg.click('#undo-btn'); await wait(); sz=await size(); ok['annuler']= sz[0]==80 and sz[2]==25
        # nom déjà pris : refusé
        await save('grand'); ok['doublon_refuse']= len((await st())['variants'])==2 and 'existe déjà' in (await pg.text_content('#toast'))
        # renommer une cote : les variantes suivent
        nm=pg.locator('#vars-box .var-name').first; await nm.fill('longueur'); await nm.press('Enter'); await wait()
        s=await st(); ok['renommage']= all('longueur' in v['values'] and 'larg' not in v['values'] for v in s['variants'])
        await pg.locator('.variant-btn', has_text='petit').click(); await wait(); ok['appliquer_apres_renommage']= (await size())[0]==40
        # mise à jour d'une variante (↻) avec les valeurs actuelles
        await pg.evaluate("window.__etabli.change(p=>{p.vars[1].value=12})"); await wait(); await pg.click(".tab[data-tab='tools']")
        await pg.locator('.variant-row', has_text='petit').locator('button[aria-label^="Mettre à jour"]').click(); await pg.wait_for_timeout(300)
        ok['maj']= (await st())['variants'][0]['values']['haut']==12
        # suppression
        await pg.locator('.variant-row', has_text='grand').locator('button[aria-label="Supprimer la variante"]').click(); await pg.wait_for_timeout(300)
        ok['suppression']= [v['name'] for v in (await st())['variants']]==['petit']
        # rechargement : les variantes sont enregistrées avec le projet
        await pg.wait_for_timeout(1500); await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.locator('.project .meta').first.click(); await wait()
        ok['reload']= [v['name'] for v in (await st())['variants']]==['petit']
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
