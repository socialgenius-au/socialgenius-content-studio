// One account-scoped, in-memory AICD session, shared by the two pilot stages.
import { ARTISTIC_STYLES, matchingDesigns, type ArtisticDesign, type ArtisticStyle, type DesignRef } from './artisticStyles'
import { PURPOSE_PAGE_SIZE, rankPurposeDesigns, visiblePurposeResults, type DirectorContext, type PurposeId } from './communicationPurposes'

export interface DirectorSession {
  selectedStyles: ArtisticStyle[]
  selectedPurpose: PurposeId | null
  styleMatchingDesignRefs: DesignRef[]
  matchingDesignRefs: DesignRef[]
  shortlistedDesignRefs: DesignRef[]
  context: DirectorContext
  exploreAlternatives: boolean
  shortlistLimit: number
  stage: 'styles' | 'purpose' | 'complete'
}
export const emptyDirectorSession = (context: DirectorContext = {kit:null}): DirectorSession => ({
  selectedStyles:[],selectedPurpose:null,styleMatchingDesignRefs:[],matchingDesignRefs:[],shortlistedDesignRefs:[],
  context,exploreAlternatives:false,shortlistLimit:PURPOSE_PAGE_SIZE,stage:'styles',
})

/** Refresh against the server's current accessible publication list, retaining user choices even if no artwork qualifies. */
export function reconcileDirectorSession(session: DirectorSession, designs: ArtisticDesign[]): DirectorSession {
  const selectedStyles = ARTISTIC_STYLES.map(s=>s.name).filter(s=>session.selectedStyles.includes(s))
  const styleMatchingDesignRefs = selectedStyles.length ? matchingDesigns(designs,selectedStyles).map(d=>d.ref) : []
  const results = session.selectedPurpose && selectedStyles.length
    ? rankPurposeDesigns(designs,selectedStyles,session.selectedPurpose,session.context) : null
  return {
    ...session,selectedStyles,styleMatchingDesignRefs,
    matchingDesignRefs:results ? results.matches.map(r=>r.design.ref) : styleMatchingDesignRefs,
    shortlistedDesignRefs:results ? visiblePurposeResults(results,session.exploreAlternatives,session.shortlistLimit).map(r=>r.design.ref) : [],
    stage:!selectedStyles.length ? 'styles' : session.stage === 'complete' && !session.selectedPurpose ? 'purpose' : session.stage,
  }
}
export const selectStyles = (styles: ArtisticStyle[], designs: ArtisticDesign[], session = emptyDirectorSession()): DirectorSession =>
  reconcileDirectorSession({...session,selectedStyles:styles,stage:'styles',exploreAlternatives:false,shortlistLimit:PURPOSE_PAGE_SIZE},designs)

export const selectPurpose = (session: DirectorSession, purpose: PurposeId, designs: ArtisticDesign[]): DirectorSession =>
  reconcileDirectorSession({...session,selectedPurpose:purpose,stage:'purpose',exploreAlternatives:false,shortlistLimit:PURPOSE_PAGE_SIZE},designs)

export function advanceDirectorSession(session: DirectorSession, designs: ArtisticDesign[]): DirectorSession {
  if (session.stage === 'styles' && session.selectedStyles.length) return reconcileDirectorSession({...session,stage:'purpose'},designs)
  if (session.stage === 'purpose' && session.selectedStyles.length && session.selectedPurpose) return reconcileDirectorSession({...session,stage:'complete'},designs)
  return session
}
