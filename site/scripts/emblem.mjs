/* Render the emblem as a shallow relief. Run from site/ with node scripts/emblem.mjs. */
import sharp from 'sharp';
const size = 1600;
// Artwork in a 1000-unit square, lit and bevelled like the home emblem.
const artwork = {
  executa: '<path d="M580 56 127 569H415L353 945 875 397H563Z"/>',
  opera: '<path d="M93 437V190H611V63L906 278 611 482V367H270V437Z M907 563V810H389V937L94 722 389 518V633H730V563Z"/>',
  analisa: '<path d="M85 825V543H309V825Z M386 825V334H610V825Z M687 825V115H911V825Z"/>',
  recomenda: '<path d="M65 500 201 364 390 553 795 148 933 286 390 829Z"/>',
  processo: [0,1,2].map(i =>
    '<path transform="translate('+i*228+' 0)" d="M60 226H237L435 500 237 774H60L258 500Z"/>').join(''),
  solucoes: '<path d="M500 94 939 309 500 524 61 309Z"/>' +
    [0,1].map(i=>'<path transform="translate(0 '+i*182+')" d="M61 491 205 421 500 566 795 421 939 491 500 706Z"/>').join(''),
  segmentos: [0,1,2,3,4,5].map(i =>
    '<path transform="rotate('+60*i+' 500 500)" d="M516 87A413 413 0 0 1 849 278L674 379A211 211 0 0 0 516 290Z"/>').join(''),
  sites: '<path fill-rule="evenodd" d="M67 165H933V720H847V344H153V692H514V778H67Z M135 228H174V268H135Z M207 228H246V268H207Z M279 228H318V268H279Z"/>' +
    '<path d="M470 420 889 624 733 669 838 834 738 895 640 728 534 846Z"/>',
};
const name = process.argv[2] || 'emblema';
if (name !== 'emblema' && !Object.hasOwn(artwork,name)) throw new Error('Unknown emblem');
const source = name === 'emblema' ? 'assets/brand/onca-matriz.png' :
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1600" viewBox="0 0 1000 1000">'+artwork[name]+'</svg>');
const alpha = await sharp(source).resize(size).extractChannel('alpha').raw().toBuffer();
for(let i=0;i<alpha.length;i++) alpha[i]=alpha[i]>160 ? 255 : alpha[i]<90 ? 0 : (alpha[i]-90)*3.6;
const d = Float32Array.from(alpha, v => v === 255 ? size : v / 255);
const pixels = Buffer.alloc(size * size * 4);
const diagonal = Math.SQRT2;
for (const step of [1,-1]) {
  for (let i = step > 0 ? size+1 : d.length-size-2; i>size && i<d.length-size-1; i+=step) {
    const j = i-size*step;
    d[i] = Math.min(d[i], d[i-step]+1, d[j]+1, d[j-1]+diagonal, d[j+1]+diagonal);
  }
}
const normal = new Float32Array(d.length);
for (let i=0;i<d.length;i++) normal[i]=Math.sqrt(Math.min(d[i],10)/10);
let seed=772;
function noise() {
  seed = (Math.imul(1664525,seed)+1013904223)>>>0;
  return seed/4294967296-.5;
}
const band = (v,center,width) => Math.exp(-(((v-center)/width)**2));
for(let y=0;y<size;y++) {
  let brush=0;
  const line=noise();
  for(let x=0;x<size;x++) {
    const i=y*size+x;
    brush=brush*.945+noise();
    const u=x/size, v=y/size;
    let a=alpha[i], light=0;
    if (a) {
      const dx=normal[i+2]-normal[i-2], dy=normal[i+2*size]-normal[i-2*size];
      const bevel=(dx*.45+dy)*2.6;
      const t=u+.62*v+.04*Math.sin(v*6);
      const face=48+169*band(t,.56,.22)+105*band(t,1.18,.17)+45*band(t,1.06,.045)
        +34*band(t,.75,.04)-24*band(t,.89,.08);
      const texture=brush*4+line*12+noise()*12;
      light=face+texture+bevel*200+42*band(d[i],1,1.2);
      if(d[i]<2)light=180+bevel*70;
    } else {
      for(let z=1;z<=18;z++) {
        if(alpha[i-z*size-Math.ceil(z/2)]>128){a=255;light=18+28*band(z,2,3)+noise()*6;break}
      }
    }
    const color=Math.min(255,Math.max(10,light));
    pixels[4*i]=color;
    pixels[4*i+1]=color*.975;
    pixels[4*i+2]=color*.92;
    pixels[4*i+3]=a;
  }
}
const small = ['executa','opera','analisa','recomenda'].includes(name);
await sharp(pixels,{raw:{width:size,height:size,channels:4}}).resize(small ? 256 : size).webp({quality:92}).toFile('assets/brand/'+name+'.webp');
