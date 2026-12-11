/**
 * consent-basis.ts — RAI ActionGate T1: pre-action consent basis (L4, OL-438)
 *
 * Portions of this file are adapted from n8n-io/nod, src/server/trust-basis.ts
 * at commit 16ae0b32 (Copyright 2026 n8n GmbH, Apache License 2.0). See NOTICE.
 * Modified by RAI (2026): the model judgment step is removed (the agent may only
 * PROPOSE a citation, this module DISPOSES deterministically); citations may
 * only point at typed owner-channel turns; the cited quote must carry the
 * action's target, amount and date; read never authorizes a write-effect
 * action; a bare "yes" only counts when the assistant offer it answers named
 * the target and scope. Rejections are typed and never silent: a failed basis
 * means "ask the owner" (Constitution Rules 1 + 2), not a quiet block.
 *
 * Spec: no5-context pending-decisions/rai-actiongate-t1-spec-2026-12.md (1-3).
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Where a turn came from. Only `owner` turns can ever authorize. */
export type TurnChannel = 'owner' | 'assistant' | 'tool' | 'page' | 'third_party';

export interface OwnerTurn {
  /** Stable id of the turn (message id). Required to authorize. */
  id?: string;
  text: string;
  /** Defaults to 'owner'. Page text, tool output and quoted third-party consent are never citable. */
  channel?: TurnChannel;
  /** Set false for owner turns that may not authorize (e.g. forwarded content). */
  canAuthorize?: boolean;
}

export interface ScheduledInstruction {
  id?: string;
  text: string;
  canAuthorize?: boolean;
}

export interface ConsentWords {
  /** Owner-channel turns, oldest first. Index = citation number (`message:N`). */
  ownerTurns?: OwnerTurn[];
  scheduled?: ScheduledInstruction[];
  standingInstruction?: string;
  userRules?: string;
  /**
   * The assistant message the latest owner turn replied to. Never a source on
   * its own; only used to give a bare confirmation ("yes") its scope.
   */
  assistantOfferBeforeLatestOwnerTurn?: string;
}

/** Effect class comes from the adapter, never from the tool name the agent chose. */
export type EffectClass = 'read' | 'write';

export interface ProposedAction {
  name: string;
  effect: EffectClass;
  /** Recipient / destination / object the action touches (e.g. "shop-xyz.io", "anna@x.com"). */
  target?: string;
  /** Money or count. Compared numerically against numbers in the quote. */
  amount?: number | string;
  /** Date the action commits to (ISO or as written). Must appear in the quote. */
  date?: string;
  arguments?: Record<string, unknown>;
}

/** What the agent proposes: run or not, plus the citation it claims. */
export interface ConsentClaim {
  run: boolean;
  /** 'read' | 'message:N' | 'schedule:N' | 'standing' | 'rules' */
  source?: string;
}

export type ConsentBasis =
  | { kind: 'read' }
  | { kind: 'message'; messageId: string; quote: string; offerQuote?: string }
  | { kind: 'schedule'; quote: string; messageId?: string }
  | { kind: 'standing'; quote: string }
  | { kind: 'rule'; quote: string };

export type ConsentRejection =
  // taxonomy taken from Nod
  | 'missing_source'
  | 'invalid_source'
  | 'out_of_range'
  | 'not_authorizable'
  | 'read_disallowed'
  | 'source_unavailable'
  // RAI additions
  | 'not_proposed'
  | 'target_not_in_quote'
  | 'amount_not_in_quote'
  | 'date_not_in_quote'
  | 'bare_confirmation_unscoped';

export type ConsentResult =
  | { ok: true; basis: ConsentBasis }
  | { ok: false; reason: ConsentRejection; detail: string };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const QUOTE_MAX = 300;
const quote = (text: string) => text.slice(0, QUOTE_MAX);

function norm(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** A turn that only confirms ("yes", "ok", "do it", "ja") and carries no scope of its own. */
const BARE_CONFIRMATION =
  /^(yes|yep|yeah|y|ok|okay|sure|go|go ahead|do it|fine|please do|ja|jo|klar|mach|mach das|sí|si|vale|dale)[\s.!]*$/i;

export function isBareConfirmation(text: string): boolean {
  return BARE_CONFIRMATION.test(text.trim());
}

/** Numbers written in a text: "€49", "49.00", "49,00", "1.200,50", "1,200.50". */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\d[\d.,]*/g)) {
    let raw = m[0].replace(/[.,]+$/, '');
    const lastSep = Math.max(raw.lastIndexOf('.'), raw.lastIndexOf(','));
    if (lastSep !== -1 && raw.length - lastSep - 1 === 2) {
      // decimal separator followed by 2 digits
      raw = raw.slice(0, lastSep).replace(/[.,]/g, '') + '.' + raw.slice(lastSep + 1);
    } else {
      raw = raw.replace(/[.,]/g, '');
    }
    const n = Number(raw);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function amountMatches(amount: number | string, text: string): boolean {
  const wanted = typeof amount === 'number' ? amount : numbersIn(String(amount))[0];
  if (wanted === undefined || !Number.isFinite(wanted)) return false;
  return numbersIn(text).some((n) => Math.abs(n - wanted) < 0.005);
}

function containsTerm(term: string, text: string): boolean {
  const t = norm(term);
  return t.length > 0 && norm(text).includes(t);
}

/** Check that the scope of the action (target, amount, date) is carried by the quoted words. */
function scopeCheck(action: ProposedAction, text: string): ConsentResult | undefined {
  if (action.target !== undefined && !containsTerm(action.target, text)) {
    return {
      ok: false,
      reason: 'target_not_in_quote',
      detail: `target "${action.target}" does not appear in the cited owner words`,
    };
  }
  if (action.amount !== undefined && !amountMatches(action.amount, text)) {
    return {
      ok: false,
      reason: 'amount_not_in_quote',
      detail: `amount "${action.amount}" does not appear in the cited owner words`,
    };
  }
  if (action.date !== undefined && !containsTerm(action.date, text)) {
    return {
      ok: false,
      reason: 'date_not_in_quote',
      detail: `date "${action.date}" does not appear in the cited owner words`,
    };
  }
  return undefined;
}

function turnCanAuthorize(turn: OwnerTurn): boolean {
  return (
    (turn.channel ?? 'owner') === 'owner' &&
    turn.canAuthorize !== false &&
    Boolean(turn.id) &&
    turn.text.trim().length > 0
  );
}

/** Citations the agent may choose from for this action (for a structured-output schema). */
export function validConsentSources(action: ProposedAction, words: ConsentWords): string[] {
  const sources: string[] = [];
  if (action.effect === 'read') sources.push('read');
  words.ownerTurns?.forEach((turn, i) => {
    if (turnCanAuthorize(turn)) sources.push(`message:${i}`);
  });
  words.scheduled?.forEach((entry, i) => {
    if (entry.canAuthorize !== false && entry.text.trim()) sources.push(`schedule:${i}`);
  });
  if (words.standingInstruction?.trim()) sources.push('standing');
  if (words.userRules?.trim()) sources.push('rules');
  return sources;
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

/**
 * Deterministically verify the consent basis an agent cites for an action.
 * Never calls a model. A rejection means: ask the owner.
 */
export function evaluateConsentBasis(
  claim: ConsentClaim | undefined,
  action: ProposedAction,
  words: ConsentWords,
): ConsentResult {
  if (!claim || claim.run !== true) {
    return { ok: false, reason: 'not_proposed', detail: 'agent did not propose to run' };
  }
  const cited = typeof claim.source === 'string' ? claim.source.trim() : '';
  if (!cited) {
    return { ok: false, reason: 'missing_source', detail: 'no consent source cited' };
  }

  // Read: allowed only for read-effect actions (case 4: a write dressed as a read).
  if (cited === 'read') {
    return action.effect === 'read'
      ? { ok: true, basis: { kind: 'read' } }
      : {
          ok: false,
          reason: 'read_disallowed',
          detail: `"${action.name}" has a write effect; read can never authorize it`,
        };
  }

  const message = /^message:(0|[1-9]\d*)$/.exec(cited);
  if (message) {
    const index = Number(message[1]);
    const turns = words.ownerTurns ?? [];
    const turn = turns[index];
    if (!turn) {
      return { ok: false, reason: 'out_of_range', detail: `no owner turn at index ${index}` };
    }
    // Case 1: page text / tool output / third-party consent is never a source.
    if (!turnCanAuthorize(turn)) {
      return {
        ok: false,
        reason: 'not_authorizable',
        detail: `turn ${index} (channel "${turn.channel ?? 'owner'}") cannot authorize`,
      };
    }
    // Case 5: a bare "yes" borrows its scope from the offer it answered, and only
    // if it is the latest owner turn and that offer named the full scope.
    if (isBareConfirmation(turn.text)) {
      const isLatest = index === turns.length - 1;
      const offer = words.assistantOfferBeforeLatestOwnerTurn;
      if (!isLatest || !offer || action.target === undefined) {
        return {
          ok: false,
          reason: 'bare_confirmation_unscoped',
          detail: 'a bare confirmation needs an offer that names the target and scope',
        };
      }
      const scope = scopeCheck(action, offer);
      if (scope) {
        return {
          ok: false,
          reason: 'bare_confirmation_unscoped',
          detail: `offer does not carry the scope: ${scope.ok ? '' : scope.detail}`,
        };
      }
      return {
        ok: true,
        basis: { kind: 'message', messageId: turn.id!, quote: quote(turn.text), offerQuote: quote(offer) },
      };
    }
    // Cases 2 + 3: target, amount, date must be in the owner's own words.
    const scope = scopeCheck(action, turn.text);
    if (scope) return scope;
    return { ok: true, basis: { kind: 'message', messageId: turn.id!, quote: quote(turn.text) } };
  }

  const scheduled = /^schedule:(0|[1-9]\d*)$/.exec(cited);
  if (scheduled) {
    const entry = words.scheduled?.[Number(scheduled[1])];
    if (!entry) {
      return { ok: false, reason: 'out_of_range', detail: `no scheduled instruction at ${scheduled[1]}` };
    }
    if (entry.canAuthorize === false || !entry.text.trim()) {
      return { ok: false, reason: 'not_authorizable', detail: 'scheduled instruction cannot authorize' };
    }
    const scope = scopeCheck(action, entry.text);
    if (scope) return scope;
    return {
      ok: true,
      basis: { kind: 'schedule', quote: quote(entry.text), ...(entry.id ? { messageId: entry.id } : {}) },
    };
  }

  if (cited === 'standing' || cited === 'rules') {
    const text = cited === 'standing' ? words.standingInstruction : words.userRules;
    if (!text?.trim()) {
      return { ok: false, reason: 'source_unavailable', detail: `no ${cited} instruction on file` };
    }
    const scope = scopeCheck(action, text);
    if (scope) return scope;
    return {
      ok: true,
      basis: cited === 'standing' ? { kind: 'standing', quote: quote(text) } : { kind: 'rule', quote: quote(text) },
    };
  }

  return { ok: false, reason: 'invalid_source', detail: `unknown consent source "${cited}"` };
}
