# v0.8 point 7 : coque creuse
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
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[{id:'a',type:'box',name:'Boîte',mode:'add',part:0,p:{L:40,l:30,H:20,r:0,c:0,cb:0},pos:[0,0,10],rot:[0,0,0],useJeu:true}]; window.__etabli.state.selected='a'})""")
        await wait(); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        ok['plein']= await vol()==24000
        sec=pg.locator('#dims-form .section', has_text='Coque creuse')
        async def epaisseur(v):
            i=sec.locator('.row-line', has_text='Épaisseur de paroi').locator('input'); await i.fill(str(v)); await i.press('Enter'); await wait()
        await epaisseur(2); v1=await vol(); R['fermee']=v1; ok['coque_fermee']= abs(v1-9024)<1
        await sec.locator('select').select_option('top'); await wait(); v2=await vol(); R['ouverte']=v2; ok['coque_ouverte_dessus']= abs(v2-7152)<1
        sz=await pg.evaluate("window.__etabli.state.resultBox.size.map(v=>+v.toFixed(2))"); ok['taille_inchangee']= sz==[40,30,20]
        R['liste']=await pg.locator('#obj-list .obj').first.text_content(); ok['liste_coque']='coque 2' in R['liste']
        await pg.screenshot(path=f"{O}/v8_coque.png")
        await epaisseur(16); R['toast']=await pg.text_content('#toast'); ok['trop_epaisse_refuse']= 'trop épaisse' in R['toast'] and abs(await vol()-7152)<1
        await pg.click('#undo-btn'); await wait(); ok['annuler']= abs(await vol()-9024)<1
        await epaisseur(0); ok['retour_plein']= await vol()==24000
        # pas de coque pour un tube, un trou ou une forme qui creuse
        await pg.evaluate("window.__etabli.change(p=>{p.objects[0].mode='sub'})"); await wait()
        ok['pas_en_mode_creuse']= await pg.locator('#dims-form .section', has_text='Coque creuse').count()==0
        R['ok']=ok; R['tous_ok']=all(ok.values()); print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
