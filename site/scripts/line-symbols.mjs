import {writeFileSync} from 'node:fs'
const artwork = {
  processo: [0,1,2].map(i =>
    '<path transform="translate('+i*228+' 0)" d="M60 226H237L435 500 237 774H60L258 500Z"/>').join(''),
  solucoes: '<path d="M500 94 939 309 500 524 61 309Z"/>' +
    [0,1].map(i=>'<path transform="translate(0 '+i*182+')" d="M61 491 205 421 500 566 795 421 939 491 500 706Z"/>').join(''),
  segmentos: [0,1,2,3,4,5].map(i =>
    '<path transform="rotate('+60*i+' 500 500)" d="M516 87A413 413 0 0 1 849 278L674 379A211 211 0 0 0 516 290Z"/>').join(''),
  sites: '<path fill-rule="evenodd" d="M67 165H933V720H847V344H153V692H514V778H67Z M135 228H174V268H135Z M207 228H246V268H207Z M279 228H318V268H279Z"/>' +
    '<path d="M470 420 889 624 733 669 838 834 738 895 640 728 534 846Z"/>',
};

for(const name of Object.keys(artwork)){
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">\n'+
    '<defs><pattern id="line" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="5" height="14" fill="#65e3ad"/></pattern></defs>\n'+
    '<g fill="url(#line)" stroke="#65e3ad" stroke-width="2">'+artwork[name]+'</g>\n</svg>\n'
  writeFileSync('assets/brand/'+name+'.svg',svg)
}
