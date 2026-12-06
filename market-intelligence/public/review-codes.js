const restaurantAspects=[
  ['taste',/\b(?:taste|tasted|flavo[u]?r|delicious|bland|tasty)\b/i],
  ['waiting time',/\b(?:wait(?:ed|ing)?|queue|minutes|slow|quick)\b/i],
  ['portion size',/\b(?:portion|serving|size)\b/i], ['freshness',/\b(?:fresh|stale)\b/i],
  ['value for money',/\b(?:value|price|expensive|overpriced|affordable)\b/i],
  ['packaging',/\b(?:package|packaging|container|leak(?:ed|ing)?)\b/i],
  ['cleanliness',/\b(?:clean|dirty|hygiene)\b/i], ['delivery',/\b(?:delivery|delivered|courier)\b/i],
  ['staff behaviour',/\b(?:staff|server|rude|polite|friendly)\b/i],
];
export function suggestReviewCodes(text) {
  const counts=new Map();
  const positive=/\b(?:delicious|great|excellent|tasty|good|quick|fresh|friendly|polite|affordable|generous|clean)\b/i;
  const negative=/\b(?:bad|bland|cold|stale|small|slow|late|rude|dirty|leak(?:ed|ing)?|overpriced|expensive)\b|\bwaited\s+\d+\s+minutes\b|\bnot\s+(?:good|fresh|clean|friendly)\b/i;
  for(const clause of text.split(/[.!?;]+|\bbut\b|\bhowever\b/i)) {
    const plus=positive.test(clause)&&!/\bnot\s+(?:good|fresh|clean|friendly)\b/i.test(clause);
    const minus=negative.test(clause);
    const sentiment=plus&&minus?'mixed':plus?'positive':minus?'negative':'neutral';
    for(const [aspect,pattern] of restaurantAspects) {
      if(pattern.test(clause)) counts.set(aspect,counts.has(aspect)&&counts.get(aspect)!==sentiment?'mixed':sentiment);
    }
  }
  return [...counts].map(([aspect,sentiment])=>aspect+':'+sentiment);
}
