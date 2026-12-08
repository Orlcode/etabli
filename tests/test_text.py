import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        pg = await b.new_page(); errs=[]; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(500)
        r = await pg.evaluate("""(async()=>{
          const S = await import('./shapes.js'); const G = await import('./geometry.js'); const C = await import('./csg.js'); const E = await import('./csg-eval.js');
          const out = {};
          for (const [txt,font,bold] of [['Hélène','ronde',false],['B8@ão%','classique',true],['Papa\\nJean','elegante',false]]) {
            const t0=performance.now();
            const o={type:'text',mode:'add',p:{S:10,H:2},f:{txt,font,bold},pos:[0,0,1],rot:[0,0,0]};
            const poly=S.buildShape(o,0,new Map()); const tris=S.polyToTris(poly);
            // étanchéité : somme vectorielle des aires = 0
            let s=[0,0,0]; for(let i=0;i<tris.length;i+=9){const u=[tris[i+3]-tris[i],tris[i+4]-tris[i+1],tris[i+5]-tris[i+2]],v=[tris[i+6]-tris[i],tris[i+7]-tris[i+1],tris[i+8]-tris[i+2]]; s[0]+=u[1]*v[2]-u[2]*v[1]; s[1]+=u[2]*v[0]-u[0]*v[2]; s[2]+=u[0]*v[1]-u[1]*v[0];}
            const b=G.bounds(tris);
            out[txt]={ms:Math.round(performance.now()-t0), polys:poly.sizes.length, size:b.size.map(v=>+v.toFixed(2)), vol:+G.volume(tris).toFixed(1), ferme: Math.hypot(...s)<1e-3};
          }
          // gravure : plaque - texte
          const pl={type:'plate',mode:'add',p:{L:80,l:30,H:3,r:5,fw:0,wave:0},f:{shape:'rect'},pos:[0,0,1.5],rot:[0,0,0]};
          const tx={type:'text',mode:'sub',p:{S:12,H:1},f:{txt:'Hélène',font:'ronde',bold:true},pos:[0,0,2.6],rot:[0,0,0]};
          const sh=[pl,tx].map(o=>{const q=S.buildShape(o,0.2,new Map());return {mode:o.mode,pos:q.pos,sizes:q.sizes,min:q.min,max:q.max}});
          const t0=performance.now(); const res=E.evaluate(sh); out.gravure={ms:Math.round(performance.now()-t0), vol:+G.volume(res).toFixed(1), plaque:+G.volume(S.polyToTris(S.buildShape(pl,0,new Map()))).toFixed(1)};
          const fest={type:'plate',mode:'add',p:{L:120,l:40,H:2.5,r:6,fw:2,wave:6},f:{shape:'rect'},pos:[0,0,1.25],rot:[0,0,0]};
          const fp=S.polyToTris(S.buildShape(fest,0,new Map())); out.cadre_feston={vol:+G.volume(fp).toFixed(1), size:G.bounds(fp).size.map(v=>+v.toFixed(2))};
          return out; })()""")
        print(json.dumps(r, ensure_ascii=False, indent=1)); print('ERR', errs); await b.close()
asyncio.run(main())
