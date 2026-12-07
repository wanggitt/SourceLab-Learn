"""Bounded retrieval recovery; deterministic roles, no model calls."""
from __future__ import annotations
import re
from dataclasses import dataclass, field


@dataclass
class RetrievalState:
    query: str
    stage: str = "retrieve"
    attempt: int = 0
    evidence: list = field(default_factory=list)
    transitions: list = field(default_factory=list)
    score: float = 0.0
    reason: str = ""


def quality(terms, evidence):
    """Lexical source-excerpt coverage, not semantic relevance or RRF rank."""
    words = list(dict.fromkeys(str(x).casefold() for x in terms if len(str(x)) > 2 or re.fullmatch(r"\d+(?:\.\d+)?", str(x))))
    if not words or not evidence:
        return 0.0
    scores = []
    for hit in evidence:
        text = str(hit.get("content", "")).casefold()
        matched = sum(bool(re.search(r"(?<![a-z0-9])" + re.escape(word) +
                                     r"(?![a-z0-9])", text)) for word in words)
        # One generic word such as "method" alone is not enough.
        scores.append(min(0.33, matched / len(words))
                      if len(words) >= 2 and matched < 2 else matched / len(words))
    return max(scores)


def retrieve_with_review(question, selected, *, retrieve, terms_for, rewrite,
                         limit=7, min_coverage=0.34, max_retries=1):
    """Planner -> retrieve -> critic -> rewrite/retrieve -> final or abstain.

    Roles are deterministic functions, NOT independent LLM agents. The bound
    prevents unapproved model calls and preserves the selected-paper scope.
    """
    if not 0 < min_coverage <= 1 or not 0 <= max_retries <= 2:
        raise ValueError("invalid graph bounds")
    state = RetrievalState(question)
    terms = terms_for(question)
    if not terms:
        state.stage, state.reason = "no_evidence", "no_testable_terms"
        state.transitions.append({"state": state.stage, "reason": state.reason})
        return state
    while True:
        method = "hybrid" if state.attempt == 0 else "sparse"
        state.transitions.append({"state": "retrieve", "attempt": state.attempt,
                                  "query": state.query, "method": method})
        hits = retrieve(state.query, selected, limit=limit, method=method)
        score = quality(terms, hits)
        state.transitions.append({"state": "review", "attempt": state.attempt,
                                  "score": round(score, 3), "count": len(hits)})
        if score >= min_coverage:
            state.evidence, state.score = hits, score
            state.stage, state.reason = "ready", "lexical_coverage"
            break
        if state.attempt >= max_retries:
            state.stage, state.reason = "no_evidence", "below_threshold"
            state.evidence, state.score = [], score
            break
        proposal = rewrite(question, "")
        if not proposal or proposal.strip().casefold() == state.query.strip().casefold():
            state.stage, state.reason = "no_evidence", "no_distinct_rewrite"
            state.evidence, state.score = [], score
            break
        state.attempt += 1
        state.query = proposal[:120]
        state.transitions.append({"state": "rewrite", "attempt": state.attempt,
                                  "query": state.query})
    state.transitions.append({"state": state.stage, "reason": state.reason})
    return state
