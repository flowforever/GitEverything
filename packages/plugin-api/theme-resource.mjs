// Pure declarative appearance input. No DOM, CSS parsing, URLs or authority.
const canonicalColor = /^#[A-F0-9]{6}$/u;
const segment = /^[a-z0-9][a-z0-9-]{0,62}$/u;
const reserved = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/u;
const keys = (o, expected) => !!o && typeof o === "object" && !Array.isArray(o)
  && Object.keys(o).length === expected.length && expected.every(k => Object.hasOwn(o,k));
const palette = {
  light: { surfaces:["#FFFFFF","#F2F2F2","#E5E5E5"], ink:"#262626" },
  dark: { surfaces:["#0C0C0C","#1C1C1C","#30343C"], ink:"#F5F5F5" },
};
function luminance(color) {
  const linear = n => {const v=n/255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;};
  const [r,g,b]=[1,3,5].map(i=>linear(parseInt(color.slice(i,i+2),16)));
  return 0.2126*r+0.7152*g+0.0722*b;
}
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
const color=value=>typeof value==="string"&&value.length===7&&canonicalColor.test(value);
export function decodeThemeResource(value) {
  if (!keys(value,["resourceVersion","id","title","mode","tokens"]) || value.resourceVersion!==1
      || typeof value.id!=="string" || !segment.test(value.id) || /\s/u.test(value.id) || reserved.test(value.id)
      || typeof value.title!=="string" || /[\uD800-\uDFFF]/u.test(value.title) || !value.title.trim()
      || new TextEncoder().encode(value.title).length>120 || /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(value.title)
      || !(value.mode==="light"||value.mode==="dark") || !keys(value.tokens,["primary","primaryForeground","accent","ring"])) return null;
  const {primary,primaryForeground,accent,ring}=value.tokens;
  if (![primary,primaryForeground,accent,ring].every(color)) return null;
  const {surfaces,ink}=palette[value.mode];
  if (contrast(primary,primaryForeground)<4.55 || contrast(accent,ink)<4.55 || contrast(primary,accent)<4.55 || contrast(ring,accent)<3.05 ||
      !surfaces.every(surface=>contrast(primary,surface)>=4.55&&contrast(ring,surface)>=3.05)) return null;
  return Object.freeze({resourceVersion:1,id:value.id,title:value.title,mode:value.mode,
    tokens:Object.freeze({primary,primaryForeground,accent,ring})});
}
