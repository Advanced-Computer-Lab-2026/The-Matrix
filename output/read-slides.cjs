const fs=require('fs'),zlib=require('zlib');
const raw=fs.readFileSync('C:/Users/hossa/Desktop/UI-UX.pdf').toString('latin1');
const objs=new Map([...raw.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)].map(m=>[+m[1],m[2]]));
function a85(s){s=s.replace(/\s/g,'').replace(/~>$/,'');let out=[],g=[];for(const c of s){if(c==='z'&&!g.length){out.push(0,0,0,0);continue;}g.push(c.charCodeAt(0)-33);if(g.length===5){put(g,4);g=[];}}if(g.length){let n=g.length-1;while(g.length<5)g.push(84);put(g,n);}function put(a,n){let v=a.reduce((x,y)=>x*85+y,0);let b=[(v>>>24)&255,(v>>>16)&255,(v>>>8)&255,v&255];out.push(...b.slice(0,n));}return Buffer.from(out);}
function stream(id){const o=objs.get(id)||'';let m=o.match(/stream\r?\n([\s\S]*?)\r?\nendstream/);if(!m)return '';let b=Buffer.from(m[1],'latin1');try{if(o.includes('ASCII85Decode'))b=a85(m[1]);if(o.includes('FlateDecode'))b=zlib.inflateSync(b);return b.toString('latin1');}catch{return '';}}
const kids=[...objs.get(2).matchAll(/(\d+) 0 R/g)].map(m=>+m[1]);
let out='';for(let i=0;i<kids.length;i++){let p=objs.get(kids[i]);let c=p.match(/\/Contents\s*(?:\[([^\]]+)\]|(\d+) 0 R)/);let ids=c?(c[2]?[+c[2]]:[...c[1].matchAll(/(\d+) 0 R/g)].map(m=>+m[1])):[];let s=ids.map(stream).join('\n');out+='\nPAGE '+(i+1)+'\n'+[...s.matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map(m=>m[1].replace(/\\([()\\])/g,'$1').replace(/\\([0-7]{1,3})/g,(_,n)=>String.fromCharCode(parseInt(n,8)))).join(' ')+'\n';}
fs.writeFileSync('output/slides-text.txt',out);console.log(out);
