# v0.8 point 2 : découpe en deux avec plots (interface, Chrome)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json, struct, zipfile, math
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
def stl_volume(path):
    d=open(path,'rb').read(); n=struct.unpack('<I',d[80:84])[0]; v=0
    for i in range(n):
        f=struct.unpack('<12fH', d[84+50*i:84+50*(i+1)])[3:12]
        a,b,c=f[0:3],f[3:6],f[6:9]
        v+=a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0])
    return v/6, n
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden && document.querySelector('#busy').hidden", timeout=120000); await pg.wait_for_timeout(200)
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[{id:'a',type:'box',name:'Gros',mode:'add',part:0,p:{L:60,l:40,H:30,r:0,c:0,cb:0},pos:[0,0,15],rot:[0,0,0],useJeu:true}]})""")
        await wait(); await pg.click(".tab[data-tab='export']"); await pg.wait_for_timeout(300)
        R['position_par_defaut']=await pg.input_value('#cut-at'); ok['position_milieu_Z']= R['position_par_defaut']=='15'
        await pg.locator('#cut-axis').select_option('0'); R['position_X']=await pg.input_value('#cut-at'); ok['position_milieu_X']= R['position_X']=='0'
        await pg.locator('#cut-axis').select_option('2')
        await pg.locator('#cut-at').fill('12'); await pg.locator('#cut-at').press('Enter')
        # aperçu
        await pg.click('#cut-preview'); await wait()
        ok['apercu']= await pg.evaluate("window.__etabli.state.cutPreview===true") and 'Aperçu' in (await pg.text_content('#overlay-warn'))
        R['info']=await pg.text_content('#cut-info'); ok['info_plots']= '2 plots' in R['info']
        await pg.screenshot(path=f"{O}/v8_decoupe_apercu.png")
        await pg.click(".tab[data-tab='tools']"); await wait()
        ok['retour_piece']= await pg.evaluate("window.__etabli.state.cutPreview===false")
        await pg.click(".tab[data-tab='export']")
        # export STL
        async with pg.expect_download() as d: await pg.click('#cut-stl')
        dl=await d.value; path=f"{O}/decoupe.stl"; await dl.save_as(path); await wait()
        vol,n=stl_volume(path); R['stl']=[round(vol,1),n]
        pin=math.pi*2.5**2*6; hole=math.pi*2.7**2*6.5
        ok['stl_volume']= abs(vol-(72000+2*pin-2*hole))<30    # pièce + 2 plots − 2 trous (jeu 0,2)
        R['nom']=dl.suggested_filename; ok['nom_fichier']= dl.suggested_filename.endswith('-decoupe.stl')
        # export 3MF
        async with pg.expect_download() as d: await pg.click('#cut-3mf')
        dl=await d.value; p3=f"{O}/decoupe.3mf"; await dl.save_as(p3)
        z=zipfile.ZipFile(p3); xml=z.read('3D/3dmodel.model').decode()
        R['3mf_objets']=xml.count('type="model"'); ok['3mf_deux_moities']= 'Moitié basse' in xml and 'Moitié haute' in xml
        # erreurs : coupe hors de la pièce
        await pg.locator('#cut-at').fill('50'); await pg.click('#cut-preview'); await pg.wait_for_timeout(500)
        ok['hors_piece']= 'intérieur' in (await pg.text_content('#toast'))
        # pièce fine : avertissement plots
        await pg.evaluate("window.__etabli.change(p=>{p.objects[0].p.l=3})"); await wait(); await pg.click(".tab[data-tab='export']")
        await pg.locator('#cut-at').fill('15'); await pg.click('#cut-preview'); await wait()
        ok['avertissement_plots']= 'Aucun plot possible' in await pg.text_content('#cut-info')
        R['ok']=ok; R['tous_ok']=all(ok.values()); print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
