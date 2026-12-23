// One account-scoped, in-memory AICD session, shared by the pilot stages.
import { ARTISTIC_STYLES, matchingDesigns, sameDesign, type ArtisticDesign, type ArtisticStyle, type DesignRef } from './artisticStyles'
import { PURPOSE_PAGE_SIZE, rankPurposeDesigns, visiblePurposeResults, type DirectorContext, type PurposeId } from './communicationPurposes'

import { completeCombination, resolveCombination, emptyCreativeChoices, pruneCreativeChoices, type CreativeChoices, type CreativeResource } from './creativeMix'

export interface DirectorSession {
  selectedStyles: ArtisticStyle[]
  selectedPurpose: PurposeId | null
  styleMatchingDesignRefs: DesignRef[]
  matchingDesignRefs: DesignRef[]
  shortlistedDesignRefs: DesignRef[]
  context: DirectorContext
  exploreAlternatives: boolean
  shortlistLimit: number
  creativeChoices: CreativeChoices
  contrastApproved?: boolean
  contentDraft?: import("./directorCompose").DirectorContent
  photoDraft?: import("../carousel-creator/components/ImagePicker").PickedImage[]
  useSourcePhotos?: boolean
  stage: 'styles' | 'purpose' | 'mix' | 'complete'
}
export const emptyDirectorSession = (context: DirectorContext = {kit:null}): DirectorSession => ({
  selectedStyles:[],selectedPurpose:null,styleMatchingDesignRefs:[],matchingDesignRefs:[],shortlistedDesignRefs:[],
  context,exploreAlternatives:false,shortlistLimit:PURPOSE_PAGE_SIZE,creativeChoices:emptyCreativeChoices(),stage:'styles',
})

/** Refresh against the server's current accessible publication list, retaining user choices even if no artwork qualifies. */
export function reconcileDirectorSession(session: DirectorSession, designs: ArtisticDesign[]): DirectorSession {
  const selectedStyles = ARTISTIC_STYLES.map(s=>s.name).filter(s=>session.selectedStyles.includes(s))
  const styleMatchingDesignRefs = selectedStyles.length ? matchingDesigns(designs,selectedStyles).map(d=>d.ref) : []
  const results = session.selectedPurpose && selectedStyles.length
    ? rankPurposeDesigns(designs,selectedStyles,session.selectedPurpose,session.context) : null
  const shortlistedDesignRefs=results ? visiblePurposeResults(results,session.exploreAlternatives,session.shortlistLimit).map(r=>r.design.ref) : []
  const creativeChoices=pruneCreativeChoices(session.creativeChoices,shortlistedDesignRefs)
  return {
    ...session,selectedStyles,styleMatchingDesignRefs,creativeChoices,contrastApproved:JSON.stringify(creativeChoices)===JSON.stringify(session.creativeChoices)?session.contrastApproved:false,
    matchingDesignRefs:results ? results.matches.map(r=>r.design.ref) : styleMatchingDesignRefs,
    shortlistedDesignRefs,
    stage:!selectedStyles.length?'styles':(session.stage==='complete'||session.stage==='mix')&&!session.selectedPurpose?'purpose':session.stage==='complete'&&Object.values(creativeChoices).some(c=>!c?.ref)?'mix':session.stage,
  }
}
export const selectStyles = (styles: ArtisticStyle[], designs: ArtisticDesign[], session = emptyDirectorSession()): DirectorSession =>
  reconcileDirectorSession({...session,selectedStyles:styles,stage:'styles',exploreAlternatives:false,shortlistLimit:PURPOSE_PAGE_SIZE},designs)

export const selectPurpose = (session: DirectorSession, purpose: PurposeId, designs: ArtisticDesign[]): DirectorSession =>
  reconcileDirectorSession({...session,selectedPurpose:purpose,stage:'purpose',exploreAlternatives:false,shortlistLimit:PURPOSE_PAGE_SIZE},designs)

export function advanceDirectorSession(session: DirectorSession, designs: ArtisticDesign[]): DirectorSession {
  if (session.stage === 'styles' && session.selectedStyles.length) return reconcileDirectorSession({...session,stage:'purpose'},designs)
  if (session.stage === 'purpose' && session.selectedStyles.length && session.selectedPurpose) return reconcileDirectorSession({...session,stage:'mix'},designs)
  return session
}

/** Save only a complete combination whose four native references are still shortlisted and available. */
export function finishDirectorSession(session:DirectorSession,resources:CreativeResource[]):DirectorSession {
  const shortlisted=resources.filter(r=>session.shortlistedDesignRefs.some(ref=>sameDesign(ref,r.ref)))
  const creativeChoices=resolveCombination(session.creativeChoices,shortlisted,session.context)
  return session.stage==='mix'&&completeCombination(creativeChoices,shortlisted)?{...session,creativeChoices,stage:'complete'}:session
}
