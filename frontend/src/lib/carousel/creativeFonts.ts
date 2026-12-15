// Curated, locally bundled open-source creative typefaces; names are the real font families.
export const CREATIVE_FONTS = [
  {
    "name": "Bodoni Moda",
    "category": "Luxury & fashion",
    "stack": "\"Bodoni Moda\", Georgia, serif"
  },
  {
    "name": "Italiana",
    "category": "Luxury & fashion",
    "stack": "\"Italiana\", Georgia, serif"
  },
  {
    "name": "Prata",
    "category": "Luxury & fashion",
    "stack": "\"Prata\", Georgia, serif"
  },
  {
    "name": "Cormorant Garamond",
    "category": "Luxury & fashion",
    "stack": "\"Cormorant Garamond\", Georgia, serif"
  },
  {
    "name": "GFS Didot",
    "category": "Luxury & fashion",
    "stack": "\"GFS Didot\", Georgia, serif"
  },
  {
    "name": "Playfair Display",
    "category": "Luxury & fashion",
    "stack": "\"Playfair Display\", Georgia, serif"
  },
  {
    "name": "Instrument Serif",
    "category": "Luxury & fashion",
    "stack": "\"Instrument Serif\", Georgia, serif"
  },
  {
    "name": "Fraunces",
    "category": "Expressive editorial",
    "stack": "\"Fraunces\", Georgia, serif"
  },
  {
    "name": "Gloock",
    "category": "Expressive editorial",
    "stack": "\"Gloock\", Georgia, serif"
  },
  {
    "name": "Yeseva One",
    "category": "Expressive editorial",
    "stack": "\"Yeseva One\", Georgia, serif"
  },
  {
    "name": "DM Serif Display",
    "category": "Expressive editorial",
    "stack": "\"DM Serif Display\", Georgia, serif"
  },
  {
    "name": "Unna",
    "category": "Expressive editorial",
    "stack": "\"Unna\", Georgia, serif"
  },
  {
    "name": "Bona Nova",
    "category": "Expressive editorial",
    "stack": "\"Bona Nova\", Georgia, serif"
  },
  {
    "name": "Baskervville",
    "category": "Expressive editorial",
    "stack": "\"Baskervville\", Georgia, serif"
  },
  {
    "name": "Pinyon Script",
    "category": "Signature & calligraphy",
    "stack": "\"Pinyon Script\", cursive"
  },
  {
    "name": "Great Vibes",
    "category": "Signature & calligraphy",
    "stack": "\"Great Vibes\", cursive"
  },
  {
    "name": "Mrs Saint Delafield",
    "category": "Signature & calligraphy",
    "stack": "\"Mrs Saint Delafield\", cursive"
  },
  {
    "name": "Allura",
    "category": "Signature & calligraphy",
    "stack": "\"Allura\", cursive"
  },
  {
    "name": "The Nautigal",
    "category": "Signature & calligraphy",
    "stack": "\"The Nautigal\", cursive"
  },
  {
    "name": "Ms Madi",
    "category": "Signature & calligraphy",
    "stack": "\"Ms Madi\", cursive"
  },
  {
    "name": "Waterfall",
    "category": "Signature & calligraphy",
    "stack": "\"Waterfall\", cursive"
  },
  {
    "name": "Poiret One",
    "category": "Vintage & heritage",
    "stack": "\"Poiret One\", Georgia, serif"
  },
  {
    "name": "Cinzel Decorative",
    "category": "Vintage & heritage",
    "stack": "\"Cinzel Decorative\", Georgia, serif"
  },
  {
    "name": "Marcellus",
    "category": "Vintage & heritage",
    "stack": "\"Marcellus\", Georgia, serif"
  },
  {
    "name": "Julius Sans One",
    "category": "Vintage & heritage",
    "stack": "\"Julius Sans One\", Georgia, serif"
  },
  {
    "name": "Raleway",
    "category": "Vintage & heritage",
    "stack": "\"Raleway\", Georgia, serif"
  },
  {
    "name": "Rye",
    "category": "Vintage & heritage",
    "stack": "\"Rye\", Georgia, serif"
  },
  {
    "name": "Forum",
    "category": "Vintage & heritage",
    "stack": "\"Forum\", Georgia, serif"
  },
  {
    "name": "Syne",
    "category": "Bold contemporary",
    "stack": "\"Syne\", Arial, sans-serif"
  },
  {
    "name": "Bricolage Grotesque",
    "category": "Bold contemporary",
    "stack": "\"Bricolage Grotesque\", Arial, sans-serif"
  },
  {
    "name": "Unbounded",
    "category": "Bold contemporary",
    "stack": "\"Unbounded\", Arial, sans-serif"
  },
  {
    "name": "Archivo Black",
    "category": "Bold contemporary",
    "stack": "\"Archivo Black\", Arial, sans-serif"
  },
  {
    "name": "Bebas Neue",
    "category": "Bold contemporary",
    "stack": "\"Bebas Neue\", Arial, sans-serif"
  },
  {
    "name": "League Spartan",
    "category": "Bold contemporary",
    "stack": "\"League Spartan\", Arial, sans-serif"
  },
  {
    "name": "Oswald",
    "category": "Bold contemporary",
    "stack": "\"Oswald\", Arial, sans-serif"
  },
  {
    "name": "Space Grotesk",
    "category": "Modern & supporting",
    "stack": "\"Space Grotesk\", Arial, sans-serif"
  },
  {
    "name": "Manrope",
    "category": "Modern & supporting",
    "stack": "\"Manrope\", Arial, sans-serif"
  },
  {
    "name": "Sora",
    "category": "Modern & supporting",
    "stack": "\"Sora\", Arial, sans-serif"
  },
  {
    "name": "Urbanist",
    "category": "Modern & supporting",
    "stack": "\"Urbanist\", Arial, sans-serif"
  },
  {
    "name": "Outfit",
    "category": "Modern & supporting",
    "stack": "\"Outfit\", Arial, sans-serif"
  },
  {
    "name": "Jost",
    "category": "Modern & supporting",
    "stack": "\"Jost\", Arial, sans-serif"
  },
  {
    "name": "Albert Sans",
    "category": "Modern & supporting",
    "stack": "\"Albert Sans\", Arial, sans-serif"
  }
] as const
export type CreativeFont = typeof CREATIVE_FONTS[number]
export const FONT_CATEGORIES = ["Luxury & fashion","Expressive editorial","Signature & calligraphy","Vintage & heritage","Bold contemporary","Modern & supporting"] as const
export const creativeFontStack=(name:string)=>CREATIVE_FONTS.find(f=>f.name===name)?.stack??`"${name}", Arial, sans-serif`
export const FONT_COMBINATIONS = [
 {name:'Luxury editorial',hero:'Bodoni Moda',accent:'Pinyon Script',support:'Jost'},
 {name:'Flourish wellness',hero:'Cormorant Garamond',accent:'Great Vibes',support:'Manrope'},
 {name:'Art deco',hero:'Poiret One',accent:'Cinzel Decorative',support:'Julius Sans One'},
 {name:'Modern fashion',hero:'Instrument Serif',accent:'Mrs Saint Delafield',support:'Urbanist'},
 {name:'Vintage botanical',hero:'Fraunces',accent:'Allura',support:'Marcellus'},
 {name:'Premium real estate',hero:'Prata',accent:'Italiana',support:'Manrope'},
 {name:'Artisan café',hero:'Gloock',accent:'The Nautigal',support:'Outfit'},
 {name:'Bold advertising',hero:'League Spartan',accent:'Syne',support:'Albert Sans'},
 {name:'Modern corporate',hero:'Space Grotesk',accent:'Instrument Serif',support:'Jost'},
] as const
export const recommendedFonts=(role:string|undefined)=>{
 const names=role==='C'||role==='CTA'||role==='O'?['Manrope','Jost','Albert Sans','Urbanist']:role==='B'||role==='L'?['Bodoni Moda','Cormorant Garamond','Italiana','Pinyon Script']:['Bodoni Moda','Instrument Serif','Cormorant Garamond','Fraunces']
 return names.map(n=>CREATIVE_FONTS.find(f=>f.name===n)!)
}
