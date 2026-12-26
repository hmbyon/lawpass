'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Question, WrongNote } from '@/lib/types'
import { useCaseMemos } from '@/lib/useCaseMemos'
import { memoText, type CaseMemoMap } from '@/lib/caseMemos'
import { getSolvedCounts, SOLVED_CHANGED_EVENT } from '@/lib/store'
import { solvedCountOf } from '@/lib/solvedMerge'
import { buildNoteMarks, markForCase, summarizeMarksForCase, type NoteMark } from '@/lib/caseMarks'
import type { ExamType, Subject } from '@/lib/types'
import { SUBJECT_UNITS } from '@/lib/units'
import { getAppMode } from '@/lib/appMode'
import { readFavoriteCases, writeFavoriteCases } from '@/lib/caseFavorites'
import { readSeenCases, writeSeenCases } from '@/lib/caseSeen'
import { FilterChips } from '@/components/filter-chips'
import {
  groupBySource, makeSourceLabeler, examMonthOf, examMonthValue, EXAM_MONTH_OPTIONS, type ExamMonthLabel,
} from '@/lib/questionSource'
import {
  buildUnifiedCaseDigest, filterCases, sortCases, withFilteredCounts, periodLabel, PERIOD_OPTIONS, examYearLabel,
  findCaseMentions, allExplanationText, previewMention, selectedUnitsOf, mergeUnitSelection,
  searchCases, questionMatcher, inOrigin, caseStudySubjectLabel, subjectsOfCase, caseStudySourceSubjects, caseStudyProblemCount, casesSummaryTail, recordProblemCount, caseStudySourceIn,
  stripBucketLabels, groupCaseStudySources, caseStudyExamLabel, caseStudyQuestionLabel, caseNumberSpans,
  toggleExpanded, allVisibleExpanded, setVisibleExpanded, expandAllNeedsConfirm, normalizeCaseNumber, citingChoiceLabels,
  type CaseGroup, type CaseSort, type CaseOrigin, type CaseSource,
} from '@/lib/caseDigest'
import type { Card, CaseIndex } from '@/lib/caseStudy/types'
import { fetchCaseCard, fetchAllRecordCards } from '@/lib/firebaseServices/caseStudy'
import { cardsWithSubject, type RecordCard } from '@/lib/record/cardStorage'
import { buildRecordIndexCards, type Correction, type KnownCases } from '@/lib/record/recordCases'
import { caseJumpStatus } from '@/lib/caseStudy/group'
import { answerRows, caseCitations, problemSummary, type AnswerRow } from '@/lib/caseStudy/answerOutline'
import type { Problem } from '@/lib/caseStudy/types'
import { renderHighlighted, type FormatRange, type Highlight } from '@/lib/highlights'
import { NoteQuestionView, asReadOnlyNote } from '@/components/note-question-view'
import { textHash } from '@/lib/caseStudy/answerFormats'
import { HighlightEditor, type HighlightEditorApi } from '@/components/highlight-editor'
import { useSavedHighlights, readSavedHighlights } from '@/lib/useSavedHighlights'

/**
 * 기출판례 — 해설에 인용된 판례를 판례 단위로 모아 보여준다.
 *
 * 판례는 파싱할 때 구조로 담긴다(Question.cases). 그 필드가 생기기 전에 파싱된 문제에는
 * 없으므로, 재파싱 전에는 목록이 비어 보이는 것이 정상이다.
 */

// 내가 객관식에서 남긴 틀림·헷갈림·찍음(문제 id → 표시). 카드·문항 버튼이 읽기만 한다
const NoteMarksContext = createContext<Map<string, NoteMark>>(new Map())
// 오답노트(문제 id → 노트). 문제 화면에 내 답·헷갈림을 그리려고 쓴다
// 판례 카드별 내 메모(키워드 한 줄 등). 요지와 판례번호 줄 사이에 보이고, 펼친 카드의 🖊️ 로 쓴다
// 출처 라벨(2023 변시 등)을 붙이는 판단자. 문제집 전체를 한 번만 훑어 만들고 모든 카드가 나눠 쓴다
// 고른 칩(과목·단원·시험유형·회차·연도)에 드는 문제인지 가리는 판단자. 칩을 안 골랐으면 null — 요약 강조는 이것으로 한다
const FilterMatchContext = createContext<((q: Question) => boolean) | null>(null)
const SourceLabelerContext = createContext<((q: Question) => string) | null>(null)
const CaseMemoContext = createContext<{ memos: CaseMemoMap; setMemo: (key: string, text: string) => void }>({ memos: {}, setMemo: () => {} })
// 내가 한 번이라도 채점해 본 문제 id (문제번호 버튼을 강조한다)
const SolvedIdsContext = createContext<Set<string>>(new Set())
const WrongNotesContext = createContext<Map<string, WrongNote>>(new Map())
// 다른 판례 카드로 넘어가기. has 는 그 판례가 이 화면의 판례 목록에 있는지, go 는 그 카드를 펼쳐 보여준다
const CaseJumpContext = createContext<{ has: (caseNumber: string) => boolean; go: (caseNumber: string) => void } | null>(null)

function MarkIcons({ mark }: { mark: NoteMark }) {
  return (
    <>
      {mark.wrong && <span className="text-red-500">✗</span>}
      {mark.confused && <span>🤔{mark.confusedWith.join('')}</span>}
      {mark.guessed && <span>🎲{mark.confused ? '' : mark.confusedWith.join('')}</span>}
    </>
  )
}

function QuestionLine({
  q,
  caseNumber,
  open,
  onToggle,
}: {
  q: Question
  caseNumber: string
  open: boolean
  onToggle: () => void
}) {
  // 판례 조각을 먼저 보여주고 해설 전체는 눌러야 나온다. 이 화면에 온 이유가 그 판례이지
  // 문제 전체가 아니기 때문이다
  const [showAll, setShowAll] = useState(false)
  // 헷갈림·찍음은 그 판례를 인용한 선지에 건 것만 보인다(markForCase). 틀림·푼 문제 표시는 문제 단위
  const mark = markForCase(q, caseNumber, useContext(NoteMarksContext).get(q.id))
  const solved = useContext(SolvedIdsContext).has(q.id)
  // 이 판례를 인용한 선지·보기 (문제번호 옆과 문제 화면에서 강조한다)
  const citing = useMemo(() => citingChoiceLabels(q, caseNumber), [q, caseNumber])
  const mentions = useMemo(() => findCaseMentions(q, caseNumber), [q, caseNumber])
  const whole = useMemo(() => allExplanationText(q), [q])
  const jump = useContext(CaseJumpContext)
  const note = useContext(WrongNotesContext).get(q.id) ?? asReadOnlyNote(q)
  // 선지 해설이 인용한 다른 판례 — 그 선지에서 바로 그 판례로 넘어가려는 것
  const otherByChoice = useMemo(() => {
    const mine = normalizeCaseNumber(caseNumber)
    const out = new Map<string, string[]>()
    for (const c of q.cases ?? []) {
      if (!c.caseNumber || normalizeCaseNumber(c.caseNumber) === mine) continue
      for (const m of findCaseMentions(q, c.caseNumber)) {
        const label = /^(.+)번 해설$/.exec(m.where)?.[1]
        if (!label) continue
        const list = out.get(label) ?? []
        if (!list.includes(c.caseNumber)) out.set(label, [...list, c.caseNumber])
      }
    }
    return out
  }, [q, caseNumber])
  // 선지별로 모은 '다른 판례' (카드 안으로 이동할 수 있는 것만)
  const othersAll = useMemo(
    () => Array.from(otherByChoice.entries()).map(([label, nums]): [string, string[]] => [label, jump ? nums.filter((n) => jump.has(n)) : []]).filter(([, nums]) => nums.length > 0),
    [otherByChoice, jump]
  )
  return (
    <div>
      {/* 문제번호를 눌러 그 자리에서 펼친다 (검토 화면과 같은 방식) */}
      <button
        onClick={onToggle}
        title={solved ? '내가 푼 문제' : undefined}
        className={`px-2 py-0.5 rounded text-xs border transition-colors ${
          open
            ? 'bg-primary text-primary-foreground border-primary'
            : solved
              ? 'bg-primary/15 text-primary border-primary/60 font-semibold hover:border-primary'
              : 'bg-muted text-muted-foreground border-border hover:border-primary/40'
        }`}
      >
        {q.no}번
        {citing.length > 0 && <span className="ml-1" title="이 판례를 인용한 선지">{citing.join('')}</span>}
        {mark && (
          <span
            className="ml-1 inline-flex gap-0.5"
            title={[mark.wrong && '틀린 적 있음', mark.confused && '헷갈림 표시', mark.guessed && '찍음 표시'].filter(Boolean).join(' · ')}
          >
            <MarkIcons mark={mark} />
          </span>
        )}
      </button>
      {open && (
        <div className="mt-1.5 mb-1 p-2.5 rounded-lg bg-muted/50 border border-border space-y-2 text-xs">
          {/* 과목은 한 단 키워 진하게. 나머지 메타는 곁들이는 정보다 */}
          <p className="text-[11px] text-muted-foreground">
            <span className="text-xs font-semibold text-foreground">{q.subject}</span>
            {' · '}
            {q.examType} · {q.year ? `${q.year}년` : '연도 미상'}
            {q.unit ? ` · ${q.unit}` : ''}
          </p>
          {/* 선학습·오답노트와 같은 문제 화면(지문·선지·O/X·요약줄·펜). 판례 탭에서는 상세 해설 블록은 빼고 요약줄까지만 보인다 */}
          <NoteQuestionView note={note} summaryOnly citedLabels={citing} />
          {othersAll.length > 0 && jump && (
            <div className="space-y-1">
              {othersAll.map(([label, nums]) => (
                <div key={label} className="flex flex-wrap items-center gap-1">
                  <span className="text-[11px] text-muted-foreground">{label} 선지 해설의 다른 판례</span>
                  {nums.map((n) => (
                    <button
                      key={n}
                      onClick={() => jump.go(n)}
                      className="px-1.5 py-0.5 rounded border border-primary/40 bg-primary/5 text-[11px] text-primary hover:bg-primary/10 transition-colors"
                      title="이 판례 카드로 이동"
                    >
                      {n} ›
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* 이 판례가 언급된 자리 */}
          {mentions.length > 0 ? (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-2 space-y-1.5">
              <p className="text-[11px] font-medium text-primary">이 판례가 언급된 부분</p>
              {mentions.map((m, i) => (
                <div key={`${m.where}-${i}`} className="space-y-0.5">
                  <p className="text-[11px] text-muted-foreground">{m.where}</p>
                  <p className="text-foreground whitespace-pre-wrap leading-relaxed"><PenText id={`q:${q.id}:m${i}`} text={m.text} /></p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              이 문제 어디에서 인용됐는지 정확히 찾지 못했습니다
            </p>
          )}

          {whole.length > 0 && (
            <div className="space-y-1.5">
              <button
                onClick={() => setShowAll((v) => !v)}
                className="text-[11px] text-muted-foreground hover:text-foreground transition-colors"
              >
                {showAll ? '해설 접기' : '해설 전체 보기'}
              </button>
              {showAll &&
                whole.map((m, i) => (
                  <div key={`all-${m.where}-${i}`} className="space-y-0.5">
                    <p className="text-[11px] text-muted-foreground">{m.where}</p>
                    <p className="text-foreground whitespace-pre-wrap leading-relaxed"><PenText id={`q:${q.id}:w${i}`} text={m.text} /></p>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// 기록형 카드(문제 풀기·답안·목차의 카드)는 판례번호를 뽑으려고 한 번만 읽어 둔다. 실패하면 지워서 다시 시도할 수 있게
const recordCardsCache = new Map<string, Promise<RecordCard[]>>()
function loadRecordCards(): Promise<RecordCard[]> {
  const mode = getAppMode()
  let p = recordCardsCache.get(mode)
  if (!p) {
    p = fetchAllRecordCards(mode)
      .then((docs) => cardsWithSubject(docs))
      .catch((e) => {
        recordCardsCache.delete(mode)
        throw e
      })
    recordCardsCache.set(mode, p)
  }
  return p
}

// 선고일 문자열("2009.02.12.")을 'YYYY-MM-DD' 로. 못 읽으면 null
function ymdOf(date: string | undefined): string | null {
  const m = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(date ?? '')
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null
}

// 사례형 카드는 판례 화면에서 출처 줄을 펼칠 때만 읽는다. 카드 단위로 한 번만 — 실패하면 지워서 다시 시도할 수 있게
const cardCache = new Map<string, Promise<Card | null>>()
function loadCard(cardId: string): Promise<Card | null> {
  const key = `${getAppMode()}|${cardId}`
  let p = cardCache.get(key)
  if (!p) {
    p = fetchCaseCard(getAppMode(), cardId).catch((e) => {
      cardCache.delete(key)
      throw e
    })
    cardCache.set(key, p)
  }
  return p
}

type CaseStudySource = Extract<CaseSource, { kind: 'caseStudy' }>

// 판례번호가 적힌 자리를 굵게. 글자만 쪼개 React 요소로 감싼다(HTML 을 넣지 않는다)
function Highlighted({ text, caseNumber }: { text: string; caseNumber: string }) {
  const spans = caseNumberSpans(text, caseNumber)
  const parts: ReactNode[] = []
  let at = 0
  spans.forEach((sp, i) => {
    if (sp.at > at) parts.push(text.slice(at, sp.at))
    parts.push(
      <strong key={i} className="font-semibold text-sky-700 dark:text-sky-300">
        {text.slice(sp.at, sp.at + sp.len)}
      </strong>
    )
    at = sp.at + sp.len
  })
  if (at < text.length) parts.push(text.slice(at))
  return <>{parts}</>
}

// ── 펜 자동표시 ─────────────────────────────────────────────
// 펼친 판례 카드 하나가 편집기(HighlightEditor) 하나를 갖는다. 카드 안의 글(요지·해설 박스·문제·답안)은 PenText 로 그려
// 필드로 등록하고, 표시는 카드(판례번호)마다 저장한다. 접힌 카드는 편집기가 없어 예전 그대로다
const PenContext = createContext<HighlightEditorApi | null>(null)
const CASE_NO_CLASS = 'font-semibold text-sky-700 dark:text-sky-300'

/**
 * 글 한 덩어리. 펜 편집기 안이면 필드(id@글자 해시)로 등록해 형광펜·밑줄·원·X 가 얹히고, 밖이면 예전과 똑같이 그린다.
 * caseNumber 를 주면 그 판례번호를 굵게(기본 서식 층) 칠한다
 */
function PenText({ id, text, caseNumber }: { id: string; text: string; caseNumber?: string }) {
  const api = useContext(PenContext)
  if (!api) return caseNumber ? <Highlighted text={text} caseNumber={caseNumber} /> : <>{text}</>
  const field = `${id}@${textHash(text)}`
  const formats: FormatRange[] | undefined = caseNumber
    ? caseNumberSpans(text, caseNumber).map((sp) => ({
        id: `cn:${sp.at}`, start: sp.at, end: sp.at + sp.len, tag: 'b', className: CASE_NO_CLASS,
      }))
    : undefined
  return (
    <span ref={api.fieldRef(field)} className="select-text">
      {renderHighlighted(text, field, api.highlights, api.remove, [], formats)}
    </span>
  )
}

// 접힌 카드의 요지. 펼쳤을 때 펜으로 친 표시(PenText 의 'sum' 필드)를 읽기 전용으로 같이 그린다.
// 편집기는 펼친 카드에만 있으므로 이 기기에 저장된 표시만 읽는다(서버 조회 없음)
function CollapsedSummary({ groupKey, text, id = 'sum' }: { groupKey: string; text: string; id?: string }) {
  const safe = groupKey.replace(/[\/\s]+/g, '_')
  const [marks, setMarks] = useState<Highlight[]>([])
  useEffect(() => {
    setMarks(readSavedHighlights('lawpass_casetabhl', safe))
  }, [safe, text])
  const field = `${id}@${textHash(text)}`
  return <>{marks.some((h) => h.field === field) ? renderHighlighted(text, field, marks) : text}</>
}

// 카드 요지. 펜 편집기 안이면 그대로 쓸 수 있는 펜 글, 아직 편집기가 없으면 저장된 표시만 읽기 전용으로 그린다
function SummaryText({ groupKey, text, id = 'sum' }: { groupKey: string; text: string; id?: string }) {
  const api = useContext(PenContext)
  return api ? <PenText id={id} text={text} /> : <CollapsedSummary groupKey={groupKey} text={text} id={id} />
}

// 편집기로 감쌀 카드. 펼친 카드만 감싼다(접힌 카드는 읽기 전용 요약만 보인다)
// suspended: 카드 안에서 문제 화면(NoteQuestionView, 자기 펜 편집기가 있다)을 열어 둔 동안은 카드 쪽 펜 층을 쉬게 한다 — 두 층이 한 획을 같이 받으면 안 된다
function PenScope({ on, suspended, groupKey, children }: { on: boolean; suspended: boolean; groupKey: string; children: ReactNode }) {
  return on ? <PenEditor groupKey={groupKey} suspended={suspended}>{children}</PenEditor> : <>{children}</>
}

// 편집기를 켜 둘 카드. 화면에서 멀어지면 쉬게 해(idle) 모두 펼친 목록에서 큰 캔버스가 수백 개 남지 않게 한다
function PenEditor({ groupKey, suspended, children }: { groupKey: string; suspended: boolean; children: ReactNode }) {
  // 카드 안의 글(요지·언급된 부분·답안)만 이 편집기가 맡는다. 문제 지문·선지·요약줄은 NoteQuestionView 가 선학습과 같은 저장소로 따로 다룬다
  const safe = groupKey.replace(/[\/\s]+/g, '_')
  const saved = useSavedHighlights('lawpass_casetabhl', safe, `casetab-${safe}`)
  const { version } = saved
  const load = () => saved.load()
  const save = (list: Highlight[]) => saved.save(list)
  const boxRef = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(true)
  useEffect(() => {
    const el = boxRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((list) => setNear(list.some((e) => e.isIntersecting)), { rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={boxRef}>
      <HighlightEditor key={`${safe}:${version}`} questionId={`casetab-${safe}`} load={load} save={save} className="space-y-2" idle={!near || suspended}>
        {(api) => <PenContext.Provider value={api}>{children}</PenContext.Provider>}
      </HighlightEditor>
    </div>
  )
}

// 소제목. 보라 = 선택형, 파랑 = 사례형 — 박스 색과 같다. 이 둘이 출처를 가르는 유일한 표시다
function SourceHeading({ tone, children }: { tone: 'objective' | 'caseStudy'; children: ReactNode }) {
  return (
    <p className={`pt-1 text-[11px] font-semibold ${tone === 'objective' ? 'text-primary' : 'text-sky-700 dark:text-sky-300'}`}>
      {children}
    </p>
  )
}

const answerLabel = (s: CaseStudySource) =>
  `${caseStudyExamLabel(s.examType, s.exam)} ${caseStudyQuestionLabel(s.qno, s.sub)} 답안`

/**
 * 파란 박스 — 보라 요지 박스("22번 해설")에 대응한다. 이 판례가 나온 모범답안 문단을 **통째로** 보여준다.
 * 판례 카드가 수백 장이라 화면에 들어올 때 사례형 카드를 읽는다(카드 단위 캐시 공유).
 * 같은 문단은 한 번만, 나머지는 "다른 답안 N가지"로 펼친다
 */
function CaseStudyAnswerBox({ sources, caseNumber }: { sources: CaseStudySource[]; caseNumber: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ label: string; text: string }[] | 'idle' | 'loading' | 'error'>('idle')
  const [showAll, setShowAll] = useState(false)
  const ordered = useMemo(() => groupCaseStudySources(sources).flatMap((b) => b.sources), [sources])

  function load() {
    setState('loading')
    Promise.all(ordered.map((s) => loadCard(s.cardId).then((card) => ({ s, card }))))
      .then((list) => {
        const seen = new Set<string>()
        const entries: { label: string; text: string }[] = []
        for (const { s, card } of list) {
          // 박스에는 법리 부분만 — 같은 문단에 이어진 사안포섭은 문항 토글의 모범답안에서 본문으로 이어진다
          for (const { law: text } of caseCitations(card?.problems.find((p) => p.id === s.problemId), caseNumber)) {
            if (seen.has(text)) continue
            seen.add(text)
            entries.push({ label: answerLabel(s), text })
          }
        }
        setState(entries)
      })
      .catch(() => setState('error'))
  }

  useEffect(() => {
    if (state !== 'idle') return
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      load()
      return
    }
    const io = new IntersectionObserver((list) => {
      if (list.some((e) => e.isIntersecting)) {
        io.disconnect()
        load()
      }
    }, { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  const box = 'rounded-lg border border-sky-500/30 bg-sky-500/5 p-2 space-y-0.5'
  return (
    <div ref={ref} className={box}>
      {state === 'idle' || state === 'loading' ? (
        <p className="text-[11px] text-muted-foreground">답안을 불러오는 중…</p>
      ) : state === 'error' ? (
        <button type="button" onClick={load} className="text-[11px] text-muted-foreground hover:text-foreground">
          답안을 불러오지 못했습니다 · 다시 시도
        </button>
      ) : state.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">모범답안에서 이 판례가 나온 문단을 찾지 못했습니다</p>
      ) : (
        <>
          {(showAll ? state : state.slice(0, 1)).map((e, i) => (
            <div key={i} className={i > 0 ? 'pt-1.5 space-y-0.5' : 'space-y-0.5'}>
              <p className="text-[11px] text-muted-foreground">{e.label}</p>
              <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                <PenText id={`cs:${i}`} text={e.text} caseNumber={caseNumber} />
              </p>
            </div>
          ))}
          {state.length > 1 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="pt-0.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {showAll ? '다른 답안 접기' : `다른 답안 ${state.length - 1}가지`}
            </button>
          )}
        </>
      )}
    </div>
  )
}

// 사례형 카드 화면(case-card-view AnswerBlock)과 같은 타이포·들여쓰기 — 박스 없이 본문 그대로
const ANSWER_INDENT: Record<string, string> = { l2: 'pl-3', l3: 'pl-6' }

/** 답안 한 줄. 판례가 나온 문단은 법리 부분(문단 시작~인용 문장 끝)만 형광펜, 판례번호는 굵게 */
function AnswerRowView({ row, caseNumber }: { row: AnswerRow; caseNumber: string }) {
  const indent = row.lv ? ANSWER_INDENT[row.lv] : ''
  if (row.kind === 'heading') {
    const tone = row.muted ? 'text-muted-foreground font-normal' : 'text-foreground'
    return (
      <p className={`${row.t === 'h1' ? 'mt-3 first:mt-0 text-sm font-bold' : 'mt-2 text-[13px] font-semibold'} ${tone} ${indent}`}>
        {row.title}
        {row.pts && <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">{row.pts}</span>}
        {row.hit && (
          <span className="ml-1.5 rounded border border-sky-500/40 bg-sky-500/10 px-1 py-px text-[10px] font-medium text-sky-700 dark:text-sky-300">
            이 판례가 나온 답안
          </span>
        )}
      </p>
    )
  }
  const end = row.highlightEnd
  return (
    <p className={`mt-1 text-[13px] leading-relaxed text-foreground/90 whitespace-pre-wrap ${indent}`}>
      {end > 0 && (
        <mark className="rounded-sm bg-yellow-200/70 px-0.5 text-foreground dark:bg-yellow-400/25 [box-decoration-break:clone]">
          <Highlighted text={row.text.slice(0, end)} caseNumber={caseNumber} />
        </mark>
      )}
      <Highlighted text={row.text.slice(end)} caseNumber={caseNumber} />
    </p>
  )
}

/**
 * 펼친 사례형 문항: 문제 요약 → 설문 → (접힌) 사례 원문 → 모범답안 전체 → 카드 보기.
 * 답안은 목차와 본문을 순서 그대로 보이고 판례가 나온 법리 부분만 칠한다. 목차가 길면 판례 주변만 먼저
 */
function ProblemDetail({ problem, caseNumber }: { problem: Problem; caseNumber: string }) {
  const [showOriginal, setShowOriginal] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const summary = problemSummary(problem)
  const ask = problem.question?.ask.trim()
  // 원문 마지막 문단이 설문과 같은 글인 경우가 많다 — 설문은 따로 보이므로 겹치면 뺀다
  const original = (problem.question?.paragraphs ?? []).filter((t) => t.trim() !== ask)
  const { rows, hiddenCount, foldable } = answerRows(problem, caseNumber, showAll)
  const found = rows.some((r) => r.kind === 'paragraph' && r.highlightEnd > 0)

  return (
    <>
      {summary.lines.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold text-muted-foreground">문제 요약</p>
          {summary.fromBrief ? (
            <ul className="list-disc pl-4 space-y-0.5 text-foreground leading-relaxed">
              {summary.lines.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          ) : (
            summary.lines.map((t, i) => <p key={i} className="text-foreground whitespace-pre-wrap leading-relaxed">{t}</p>)
          )}
        </div>
      )}
      {problem.question?.ask && (
        <p className="text-foreground font-medium border-l-2 border-sky-500 pl-2 leading-relaxed">{problem.question.ask}</p>
      )}
      {original.length > 0 && (
        <div className="space-y-1">
          <button type="button" onClick={() => setShowOriginal((v) => !v)} className="text-[11px] text-muted-foreground hover:text-foreground">
            {showOriginal ? '▾ 사례 원문 접기' : '▸ 사례 원문 보기'}
          </button>
          {showOriginal && original.map((t, i) => (
            <p key={i} className="text-foreground whitespace-pre-wrap leading-relaxed">{t}</p>
          ))}
        </div>
      )}

      <div className="border-t border-border pt-2">
        <p className="mb-1 text-[11px] font-semibold text-muted-foreground">모범답안</p>
        {rows.map((r) => <AnswerRowView key={r.blockIndex} row={r} caseNumber={caseNumber} />)}
        {foldable && (hiddenCount > 0 || showAll) && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-[11px] text-muted-foreground hover:text-foreground">
            {showAll ? '답안 접기' : `전체 답안 보기 (${hiddenCount}개 더)`}
          </button>
        )}
        {!found && <p className="mt-1 text-[11px] text-muted-foreground">모범답안에서 이 판례가 나온 문단을 찾지 못했습니다</p>}
      </div>
    </>
  )
}

/**
 * 사례형 문항 버튼 하나 — 선택형 "22번"(QuestionLine)과 같은 자리·같은 방식으로 그 자리에서 펼친다.
 * 펼치면 문제(사안 원문·설문)와 이 판례가 나온 답안 문단, 그리고 '카드 보기'(카드로 이동)를 보여준다.
 * 카드로 가기 전에 그 문항이 아직 있는지 확인하고, 지워졌으면 이동하지 않고 안내만 한다
 */
function CaseStudyQuestionLine({
  source,
  caseNumber,
  open,
  onToggle,
  onOpenCard,
}: {
  source: CaseStudySource
  caseNumber: string
  open: boolean
  onToggle: () => void
  onOpenCard?: (cardId: string, problemId: string) => void
}) {
  const [card, setCard] = useState<Card | null | undefined | 'error'>(undefined)
  const [jumpMsg, setJumpMsg] = useState<string | null>(null)
  useEffect(() => {
    if (!open || (card !== undefined && card !== 'error')) return
    let alive = true
    loadCard(source.cardId)
      .then((c) => alive && setCard(c))
      .catch(() => alive && setCard('error'))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, source.cardId])

  function openCard() {
    if (!onOpenCard) return
    setJumpMsg(null)
    loadCard(source.cardId)
      .then((c) => {
        const status = caseJumpStatus(c, source.problemId)
        if (status === 'ok') onOpenCard(source.cardId, source.problemId)
        else setJumpMsg(status === 'missing-card' ? '이 카드는 지금 사례형 목록에 없습니다' : '카드에서 이 문항을 찾지 못했습니다')
      })
      .catch(() => setJumpMsg('사례형 카드를 불러오지 못했습니다'))
  }

  const problem = card && card !== 'error' ? card.problems.find((p) => p.id === source.problemId) : undefined
  return (
    <div>
      <button
        onClick={onToggle}
        className={`px-2 py-0.5 rounded text-xs border transition-colors ${
          open
            ? 'bg-primary text-primary-foreground border-primary'
            : 'bg-muted text-muted-foreground border-border hover:border-primary/40'
        }`}
      >
        {caseStudyQuestionLabel(source.qno, source.sub)}
      </button>
      {open && (
        <div className="mt-1.5 mb-1 p-2.5 rounded-lg bg-muted/50 border border-border space-y-2 text-xs">
          <p className="text-[11px] text-muted-foreground">
            <span className="text-xs font-semibold text-foreground">{caseStudySubjectLabel(source.subject)}</span>
            {' · '}
            {caseStudyExamLabel(source.examType, source.exam)} · {source.cardTitle}
          </p>
          {card === undefined ? (
            <p className="text-[11px] text-muted-foreground">문제를 불러오는 중…</p>
          ) : card === 'error' ? (
            <p className="text-[11px] text-muted-foreground">사례형 카드를 불러오지 못했습니다</p>
          ) : !problem ? (
            <p className="text-[11px] text-muted-foreground">이 카드에서 문항을 찾지 못했습니다</p>
          ) : (
            <ProblemDetail problem={problem} caseNumber={caseNumber} />
          )}
          {onOpenCard && (
            <div className="flex items-center gap-2">
              <button type="button" onClick={openCard} className="text-[11px] text-primary hover:underline">
                카드 보기 →
              </button>
              {jumpMsg && <span className="text-[11px] text-amber-600 dark:text-amber-400">{jumpMsg}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function CaseCard({
  group,
  allQuestions,
  openId,
  onOpen,
  favorite,
  onToggleFavorite,
  seen,
  onToggleSeen,
  origin,
  unified,
  onOpenCaseCard,
  onOpenRecordCard,
  expanded,
  onToggleExpand,
}: {
  group: CaseGroup
  // 출처에 파일명을 붙일지는 전체 문제집을 봐야 안다 (같은 회차의 다른 판본이 있는지)
  allQuestions: Question[]
  openId: string | null
  onOpen: (id: string | null) => void
  favorite: boolean
  onToggleFavorite: (key: string) => void
  // 다시 볼 판례 체크(✓). 위쪽 '체크한 것만 보기'로 모아 본다
  seen: boolean
  onToggleSeen: (key: string) => void
  // 출처 칩. 사례형 칩이면 선택형 출처는 접어 두고, 선택형 칩이면 예전 카드와 같다
  origin: CaseOrigin
  // 사례형 출처가 하나라도 있는 통합 화면인가. 아니면 카드가 예전과 한 글자도 다르지 않다
  unified: boolean
  onOpenCaseCard?: (cardId: string, problemId: string) => void
  // 기록형 출처 칩. 주면 기록형 화면의 그 카드로 간다
  onOpenRecordCard?: (cardId: string) => void
  // 접힌 카드는 판례번호 줄(메타)까지만 그리고, 그 아래(출처·박스·문항 토글)는 마운트하지 않는다
  expanded: boolean
  onToggleExpand: () => void
}) {
  // 카드에서 바로 보여줄 조각. 판례 목록을 훑는 사람이 매번 문제를 펼쳐 보게 할 이유가 없다
  const preview = useMemo(() => (expanded ? previewMention(group) : null), [group, expanded])
  const showObjective = origin === 'all' || origin === 'objective'
  const csAll = unified ? group.sources.filter((s): s is CaseStudySource => s.kind === 'caseStudy') : []
  const caseStudySources = csAll.filter((s) => !s.record && caseStudySourceIn(s, origin))
  // 기록형은 답안·문제 카드가 없다 — 라벨만 보인다
  const recordSources = csAll.filter((s) => s.record && caseStudySourceIn(s, origin))
  const hasCaseStudy = caseStudySources.length > 0
  const hasRecord = recordSources.length > 0
  const hasObjective = showObjective && group.questions.length > 0
  // 고른 칩에 드는 요약은 진하게, 안 드는 요약은 흐리게 — 칩을 골랐고 요약마다 갈릴 때만 (모두 같으면 그대로)
  const matchQ = useContext(FilterMatchContext)
  // 요약 전부(접힌 카드에서도 보인다). 첫 줄은 가장 긴 요약(대표)이고 나머지는 많은 문제가 쓴 순이다. 출처 라벨은 펼쳤을 때만 보인다.
  // 라벨은 목록 전체가 한 번 만든 판단자로 붙인다
  const labelOf = useContext(SourceLabelerContext)
  const summaryItems = useMemo(() => {
    const whereOf = (qs: Question[]) => {
      const buckets = new Map<string, Question[]>()
      for (const q of qs) {
        const label = labelOf ? labelOf(q) : `${q.year}년`
        buckets.set(label, [...(buckets.get(label) ?? []), q])
      }
      return stripBucketLabels(Array.from(buckets, ([label, questions]) => ({ label, questions })))
        .map((b) => `${b.label} ${b.questions.map((q) => `${q.no}번`).join('·')}`)
        .join(' / ')
    }
    const all = group.summary ? [{ id: 'sum', text: group.summary, questions: group.summaryQuestions }] : []
    for (const it of group.otherSummaryList) all.push({ id: 'os', text: it.text, questions: it.questions })
    return all.map((it) => ({ id: it.id, text: it.text, where: expanded ? whereOf(it.questions) : '', match: matchQ ? it.questions.some(matchQ) : true }))
  }, [group.summary, group.summaryQuestions, group.otherSummaryList, labelOf, matchQ, expanded])
  // 칩을 골랐으면 조건에 드는 요약은 진하게(전부 해당하면 전부 진하게), 안 드는 요약은 흐리게. 하나도 안 드는 카드는 그대로 둔다
  const emphasize = !!matchQ && summaryItems.some((it) => it.match)
  const toneOf = (match: boolean) => (!emphasize ? 'text-foreground' : match ? 'text-foreground font-semibold' : 'text-muted-foreground')
  // 내 메모. 접힌 카드에서는 한 줄만 보이고, 펼친 카드의 🖊️ 로 쓰고 고친다
  const { memos, setMemo } = useContext(CaseMemoContext)
  const memo = memoText(memos, group.key)
  const [memoOpen, setMemoOpen] = useState(false)
  const [memoDraft, setMemoDraft] = useState('')
  useEffect(() => {
    if (!expanded) setMemoOpen(false)
  }, [expanded])
  function toggleMemo() {
    if (memoOpen) {
      setMemoOpen(false)
    } else {
      setMemoDraft(memo)
      setMemoOpen(true)
    }
  }
  function saveMemo() {
    setMemo(group.key, memoDraft.trim())
    setMemoOpen(false)
  }
  // 이 판례를 인용한 문제 중 내가 틀리거나 헷갈림·찍음으로 표시한 문제 수 (선택형 출처에서만)
  const noteMarks = useContext(NoteMarksContext)
  const markSummary = useMemo(() => (showObjective ? summarizeMarksForCase(group.questions, group.caseNumber, noteMarks) : null), [showObjective, group.questions, noteMarks])
  // 출제 횟수는 소스별로 ("선택형 3 · 사례형 2", 0 은 생략). 통합 화면이 아니면 예전 표기
  const countLabel = unified
    ? [
        showObjective && group.counts.objective > 0 && `선택형 ${group.counts.objective}`,
        (origin === 'all' || origin === 'caseStudy') && group.counts.caseStudy > 0 && `사례형 ${group.counts.caseStudy}`,
        (origin === 'all' || origin === 'record') && group.counts.record > 0 && `기록형 ${group.counts.record}`,
      ].filter(Boolean).join(' · ')
    : `${group.count}회 출제`
  return (
    <div data-case-key={group.key} className="bg-card border border-border rounded-xl p-3.5 space-y-2">
      <PenScope on={expanded} suspended={!!openId?.startsWith(`${group.key}|`)} groupKey={group.key}>
      {/* 헤더(요지·횟수·판례번호 줄)를 누르면 펼치고 접는다. 키보드는 오른쪽 ▸/▾ 버튼이 맡는다(aria-expanded).
          별은 헤더 클릭으로 번지지 않게 막는다 */}
      <div
        className="space-y-2 cursor-pointer"
        onClick={() => {
          // 요지 글자를 골라 형광펜을 치는 중이면 카드를 접지 않는다
          if (expanded && window.getSelection()?.toString().trim()) return
          onToggleExpand()
        }}
      >
      <div className="flex items-start gap-2">
        {/* 별을 누르면 즐겨찾기. 위쪽 "즐겨찾기만" 으로 모아 볼 수 있다 */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onToggleFavorite(group.key)
          }}
          aria-pressed={favorite}
          aria-label={favorite ? '즐겨찾기 해제' : '즐겨찾기에 추가'}
          title={favorite ? '즐겨찾기 해제' : '즐겨찾기에 추가'}
          className={`shrink-0 text-lg leading-none -mt-0.5 transition-colors ${
            favorite ? 'text-yellow-500' : 'text-muted-foreground/50 hover:text-yellow-500'
          }`}
        >
          {favorite ? '★' : '☆'}
        </button>
        {/* 체크 칸. 펜 자동표시로 읽은 흔적이 남으므로 이 칸은 '다시 보고 싶은 판례'를 가리는 용도다(위쪽 '체크한 것만 보기') */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onToggleSeen(group.key)
          }}
          aria-pressed={seen}
          aria-label={seen ? '체크 해제' : '다시 볼 판례로 체크'}
          title={seen ? '체크 해제' : '다시 볼 판례로 체크'}
          className={`shrink-0 w-[18px] h-[18px] -mt-0.5 rounded border text-[12px] leading-none flex items-center justify-center transition-colors ${
            seen
              ? 'bg-emerald-500 border-emerald-500 text-white'
              : 'border-muted-foreground/40 text-transparent hover:border-emerald-500'
          }`}
        >
          ✓
        </button>
        {group.summary ? (
          // 요약이 하나면 그대로, 둘 이상이면 같은 크기의 불릿으로 쭉 나열한다 (같은 판례도 문제마다 다른 쟁점으로 요약돼 있다)
          summaryItems.length === 1 ? (
            <p className={`flex-1 text-sm leading-relaxed ${toneOf(summaryItems[0].match)}`}>
              <SummaryText groupKey={group.key} text={group.summary} />
            </p>
          ) : (
            <ul className="flex-1 min-w-0 space-y-1.5">
              {summaryItems.map((it) => (
                <li key={`${it.id}:${it.text}`} className="flex gap-1.5 text-sm leading-relaxed">
                  <span aria-hidden className="shrink-0 text-muted-foreground">•</span>
                  <div className="min-w-0 flex-1">
                    <p className={toneOf(it.match)}>
                      <SummaryText groupKey={group.key} text={it.text} id={it.id} />
                    </p>
                    {it.where && <p className="text-[11px] font-normal text-muted-foreground">{it.where}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : (
          // 사례형에만 나온 판례는 요지가 없다. 오류가 아니므로 보조 문구로만
          <p className="flex-1 text-sm text-muted-foreground leading-relaxed">요지 없음</p>
        )}
        <span className="shrink-0 text-xs font-semibold text-primary tabular-nums">{countLabel}</span>
        {expanded && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              toggleMemo()
            }}
            aria-label={memo ? '메모 고치기' : '메모 쓰기'}
            title={memo ? '메모 고치기' : '이 판례에 메모 (키워드 등)'}
            className={`shrink-0 -mt-0.5 text-sm leading-none transition-colors ${memo ? 'text-yellow-500' : 'text-muted-foreground hover:text-foreground'}`}
          >
            🖊️
          </button>
        )}
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? '판례 접기' : '판례 펼치기'}
          onClick={(e) => {
            e.stopPropagation()
            onToggleExpand()
          }}
          className="shrink-0 -mt-0.5 w-5 text-sm leading-none text-muted-foreground hover:text-foreground"
        >
          {expanded ? '▾' : '▸'}
        </button>
      </div>

      {/* 내 메모: 요지와 판례번호 줄 사이. 접힌 카드에서는 한 줄만, 편집 중에는 입력칸 */}
      {memoOpen ? (
        <div onClick={(e) => e.stopPropagation()} className="space-y-1.5">
          <textarea
            value={memoDraft}
            onChange={(e) => setMemoDraft(e.target.value)}
            placeholder="이 판례의 키워드·메모 (예: 사증발급거부처분)"
            rows={2}
            autoFocus
            className="w-full bg-input border border-border rounded-lg px-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-none"
          />
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setMemoOpen(false)} className="text-xs text-muted-foreground hover:text-foreground">취소</button>
            {memo && (
              <button type="button" onClick={() => { setMemo(group.key, ''); setMemoOpen(false) }} className="text-xs text-red-400 hover:text-red-300">삭제</button>
            )}
            <button type="button" onClick={saveMemo} className="text-xs text-primary font-medium hover:opacity-80">저장</button>
          </div>
        </div>
      ) : (
        memo && (
          <p
            className={`px-2 py-1 bg-yellow-100 text-yellow-900 border-l-2 border-yellow-500/50 rounded-r text-xs break-words dark:bg-yellow-900/20 dark:text-yellow-300 ${expanded ? 'whitespace-pre-wrap' : 'line-clamp-1'}`}
          >
            🖊️ {memo}
          </p>
        )
      )}

      <p className="text-[11px] text-muted-foreground">
        {group.court ? `${group.court} ` : ''}
        {group.decidedDate ? `${group.decidedDate} 선고 ` : ''}
        <span className="text-foreground">{group.caseNumber}</span>
        {group.otherSummaries > 0 && ` · 요약 ${group.otherSummaries + 1}가지`}
      </p>
      {markSummary && (
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {markSummary.wrong > 0 && (
            <span className="px-1.5 py-0.5 rounded-full border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400">✗ 틀림 {markSummary.wrong}</span>
          )}
          {markSummary.confused > 0 && (
            <span className="px-1.5 py-0.5 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400">🤔 헷갈림 {markSummary.confused}</span>
          )}
          {markSummary.guessed > 0 && (
            <span className="px-1.5 py-0.5 rounded-full border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-400">🎲 찍음 {markSummary.guessed}</span>
          )}
        </div>
      )}
      </div>

      {expanded && (
      <>

      {/* 해설에 실제로 적힌 문장 — 요지는 요약이라 표현이 다듬어져 있다.
          길이는 previewMention 이 결론 문장을 남기며 줄여 둔다. CSS 로 한 번 더 접으면
          그 결론이 접힌 자리 아래로 밀려나므로 여기서는 접지 않는다.
          전문은 그 문제번호를 누르면 나온다 */}
      {/* 사례형 출처가 함께 보일 때만 소제목으로 가른다. 선택형 출처만 있거나 선택형 칩이면 예전 카드 그대로 */}
      {(hasCaseStudy || hasRecord) && hasObjective && <SourceHeading tone="objective">선택형</SourceHeading>}
      {showObjective && preview && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-2 space-y-0.5">
          <p className="text-[11px] text-muted-foreground">
            {preview.q.no}번 {preview.mention.where}
          </p>
          <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
            <PenText id="pv" text={preview.mention.text} />
          </p>
        </div>
      )}

      {/* 출처별로 묶는다. 판례 하나가 여러 회차에 걸쳐 나오는 것이 이 화면의 핵심이라,
          문제번호만 늘어놓으면 어느 시험 것인지 알 수 없다 */}
      {hasObjective && (
      <div className="space-y-1.5">
        {/* 라벨 뒤 괄호(문제집 파일명)는 이 화면에서는 떼고, 같은 라벨이 되면 한 줄로 합친다 */}
        {stripBucketLabels(groupBySource(group.questions, allQuestions)).map((bucket) => (
          <div key={bucket.label} className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground shrink-0">{bucket.label}</span>
            {bucket.questions.map((q) => (
              <QuestionLine
                key={q.id}
                q={q}
                caseNumber={group.caseNumber}
                open={openId === `${group.key}|${q.id}`}
                onToggle={() => onOpen(openId === `${group.key}|${q.id}` ? null : `${group.key}|${q.id}`)}
              />
            ))}
          </div>
        ))}
      </div>
      )}

      {hasCaseStudy && (
        <>
          <SourceHeading tone="caseStudy">사례형</SourceHeading>
          <CaseStudyAnswerBox sources={caseStudySources} caseNumber={group.key} />
          <div className="space-y-1.5">
            {groupCaseStudySources(caseStudySources).map((bucket) => (
              <div key={bucket.label} className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground shrink-0">{bucket.label}</span>
                {bucket.sources.map((src) => {
                  const id = `${group.key}|cs|${src.problemId}`
                  return (
                    <CaseStudyQuestionLine
                      key={src.problemId}
                      source={src}
                      caseNumber={group.key}
                      open={openId === id}
                      onToggle={() => onOpen(openId === id ? null : id)}
                      onOpenCard={onOpenCaseCard}
                    />
                  )
                })}
              </div>
            ))}
          </div>
        </>
      )}

      {hasRecord && (
        <>
          <SourceHeading tone="caseStudy">기록형</SourceHeading>
          <div className="space-y-1.5">
            {Array.from(new Set(recordSources.map((s) => s.subject))).map((subject) => (
              <div key={subject} className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground shrink-0">{caseStudySubjectLabel(subject)}</span>
                {recordSources.filter((s) => s.subject === subject).map((src) => (
                  onOpenRecordCard ? (
                    <button
                      key={src.problemId}
                      type="button"
                      onClick={() => onOpenRecordCard(src.cardId)}
                      title="기록형 답안·목차에서 이 카드 열기"
                      className="px-2 py-0.5 rounded text-xs border bg-muted text-muted-foreground border-border hover:border-primary/40 hover:text-primary transition-colors"
                    >
                      {src.problemLabel} →
                    </button>
                  ) : (
                    <span key={src.problemId} className="px-2 py-0.5 rounded text-xs border bg-muted text-muted-foreground border-border">
                      {src.problemLabel}
                    </span>
                  )
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      </>
      )}
      </PenScope>
    </div>
  )
}

const EXAM_TYPES: ExamType[] = ['변호사시험', '모의고사']

const ORIGIN_KEY = 'lawpass_cases_origin'
const ORIGINS: { id: CaseOrigin; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'objective', label: '선택형' },
  { id: 'caseStudy', label: '사례형' },
  { id: 'record', label: '기록형' },
]

export function CasesTab({
  questions,
  caseIndex,
  caseIndexError = false,
  onOpenCaseCard,
  onOpenRecordCard,
  wrongNotes = [],
}: {
  questions: Question[]
  // 내 오답노트. 기출판례에 틀림·헷갈림·찍음 표시를 붙이는 데만 쓴다(읽기 전용)
  wrongNotes?: WrongNote[]
  // 사례형 색인. 없으면(불러오는 중·실패·로그인 전) 예전과 똑같은 선택형 판례 화면이다
  caseIndex?: CaseIndex | null
  caseIndexError?: boolean
  // 사례형 출처 줄의 '카드 보기'. 주면 그 카드·문항으로 간다(app-shell 이 사례형으로 바꿔 연다)
  onOpenCaseCard?: (cardId: string, problemId: string) => void
  // 기록형 출처 칩. 주면 기록형 화면의 그 카드(답안·목차)로 간다
  onOpenRecordCard?: (cardId: string) => void
}) {
  const baseDigest = useMemo(() => buildUnifiedCaseDigest(questions, caseIndex), [questions, caseIndex])
  // 기록형 출처 — 기록형 카드의 교재 답안·정리 표에서 판례번호를 뽑아 보탠다. 카드를 다 읽은 뒤에 digest 를 다시 만든다
  const [recordCards, setRecordCards] = useState<RecordCard[] | null>(null)
  useEffect(() => {
    let alive = true
    loadRecordCards()
      .then((cards) => alive && setRecordCards(cards))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  const { digest, recordCorrections } = useMemo((): { digest: typeof baseDigest; recordCorrections: Correction[] } => {
    if (!recordCards || recordCards.length === 0) return { digest: baseDigest, recordCorrections: [] }
    // 같은 선고일인데 번호가 한 글자 다른 기록형 번호를 이 판례들에 맞추려고, 이미 있는 판례의 번호·선고일을 넘긴다
    const known: KnownCases = new Map(baseDigest.groups.map((g) => [g.key, { date: ymdOf(g.decidedDate), caseNumber: g.caseNumber }]))
    const have = new Set((caseIndex?.cards ?? []).map((c) => c.id))
    const built = buildRecordIndexCards(recordCards.filter((c) => !have.has(c.id)), known)
    if (built.cards.length === 0) return { digest: baseDigest, recordCorrections: built.corrections }
    return {
      digest: buildUnifiedCaseDigest(questions, { schema: 1, cards: [...(caseIndex?.cards ?? []), ...built.cards] }),
      recordCorrections: built.corrections,
    }
  }, [baseDigest, recordCards, questions, caseIndex])
  const noteMarks = useMemo(() => buildNoteMarks(wrongNotes), [wrongNotes])
  const caseMemos = useCaseMemos()
  const sourceLabeler = useMemo(() => makeSourceLabeler(questions), [questions])
  // 풀어본 문제(채점 기록 + 오답노트 횟수). 대시보드의 '푼 문제'와 같은 기준이다. 동기화로 받은 기록도 반영되게 바뀔 때마다 다시 읽는다
  const [solvedCounts, setSolvedCounts] = useState<Record<string, number>>(() => getSolvedCounts())
  useEffect(() => {
    const onChanged = () => setSolvedCounts(getSolvedCounts())
    onChanged()
    window.addEventListener(SOLVED_CHANGED_EVENT, onChanged)
    return () => window.removeEventListener(SOLVED_CHANGED_EVENT, onChanged)
  }, [])
  const solvedIds = useMemo(() => {
    const noteTotals = new Map(wrongNotes.map((n) => [n.questionId, n.totalCount ?? 0]))
    const ids = new Set<string>()
    for (const id of new Set([...noteTotals.keys(), ...Object.keys(solvedCounts)])) {
      if (solvedCountOf(id, solvedCounts, noteTotals.get(id)) > 0) ids.add(id)
    }
    return ids
  }, [wrongNotes, solvedCounts])
  // 한 문제에 노트가 여럿이면 선지 표시(헷갈림·찍음·내 답)가 담긴 노트를 먼저, 그다음 가장 최근 것을 쓴다
  const notesById = useMemo(() => {
    const rank = (n: WrongNote) => (n.confusedWith && n.confusedWith.length > 0 ? 2 : n.status ? 1 : 0)
    const m = new Map<string, WrongNote>()
    for (const n of wrongNotes) {
      const prev = m.get(n.questionId)
      if (!prev || rank(n) > rank(prev) || (rank(n) === rank(prev) && (n.createdAt ?? 0) >= (prev.createdAt ?? 0))) m.set(n.questionId, n)
    }
    return m
  }, [wrongNotes])
  // 사례형 출처가 실제로 하나라도 있을 때만 출처 칩·소스별 횟수를 켠다.
  // v1 색인(문항 cases 없음)이나 색인 없음이면 화면이 예전과 한 글자도 다르지 않다
  const unified = useMemo(() => digest.groups.some((g) => g.counts.caseStudy > 0 || g.counts.record > 0), [digest.groups])
  const [origin, setOrigin] = useState<CaseOrigin>('all')
  useEffect(() => {
    try {
      const saved = localStorage.getItem(ORIGIN_KEY)
      if (saved === 'all' || saved === 'objective' || saved === 'caseStudy' || saved === 'record') setOrigin(saved)
    } catch {
      // 저장소를 못 읽으면 기본값(전체)으로 둔다
    }
  }, [])
  function changeOrigin(next: CaseOrigin) {
    setOrigin(next)
    try {
      localStorage.setItem(ORIGIN_KEY, next)
    } catch {
      // 기억하지 못해도 이번 화면에는 적용된다
    }
  }
  // 통합 화면이 아니면 늘 선택형 기준 — counts.objective 는 count 와 같아 숫자·정렬이 예전 그대로다
  const effectiveOrigin: CaseOrigin = unified ? origin : 'objective'
  const [openId, setOpenId] = useState<string | null>(null)
  // 펼친 판례 카드(정규화한 판례번호). 이 화면에만 있는 메모리 상태라 필터·칩·검색·정렬을 바꿔도,
  // 사례형 카드에 갔다 돌아와도 그대로다(판례 화면은 숨길 뿐 언마운트하지 않는다). 저장하지 않는다
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [confirmExpandAll, setConfirmExpandAll] = useState<number | null>(null)
  function toggleCard(key: string) {
    // 접을 때 그 카드 안에서 열어 둔 문항 토글도 닫는다 (openId 는 "판례key|…")
    if (expanded.has(key) && openId?.startsWith(`${key}|`)) setOpenId(null)
    setExpanded((prev) => toggleExpanded(prev, key))
  }
  // 기본은 선고 시기 전체·출제횟수순. 선고 시기를 좁히면 오래전에 선고된 판례는 목록에서 빠지므로 처음엔 전부 보여준다
  const [years, setYears] = useState<number | null>(null)
  const [subjects, setSubjects] = useState<string[]>([])
  const [units, setUnits] = useState<string[]>([])
  const [examTypes, setExamTypes] = useState<ExamType[]>([])
  const [examMonths, setExamMonths] = useState<ExamMonthLabel[]>([])
  const [examYears, setExamYears] = useState<string[]>([])
  // 칩을 골랐으면 그 조건에 드는 문제의 요약을 카드에서 강조한다(사례형·기록형 출처만 볼 때는 요약이 선택형 것이라 강조하지 않는다)
  const filterMatcher = useMemo(
    () =>
      (subjects.length > 0 || units.length > 0 || examTypes.length > 0 || examMonths.length > 0 || examYears.length > 0) && (effectiveOrigin === 'all' || effectiveOrigin === 'objective')
        ? questionMatcher({ subjects, units, examTypes, examMonths, examYears })
        : null,
    [subjects, units, examTypes, examMonths, examYears, effectiveOrigin]
  )
  const [sort, setSort] = useState<CaseSort>('count')
  const [query, setQuery] = useState('')
  // 즐겨찾기. 저장소는 브라우저라 마운트 뒤에 읽는다(서버 렌더와 첫 화면을 맞추려는 것)
  const [favs, setFavs] = useState<Set<string>>(() => new Set())
  const [onlyFav, setOnlyFav] = useState(false)
  // ✓ 체크한 판례만 보기 — 펜 자동표시로 읽은 흔적이 남으므로 ✓ 는 '다시 볼 판례', ★ 는 '마지막에 꼭 볼 판례'로 쓴다
  const [onlySeen, setOnlySeen] = useState(false)
  // "내가 표시한 것만 보기": 내가 틀리거나 헷갈림·찍음으로 표시한 문제가 인용한 판례만
  const [onlyMarked, setOnlyMarked] = useState(false)
  // 봤어요 체크. 즐겨찾기처럼 마운트 뒤에 브라우저 저장소에서 읽는다
  const [seen, setSeen] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    setSeen(readSeenCases(getAppMode()))
  }, [])
  function toggleSeen(key: string) {
    setSeen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      writeSeenCases(getAppMode(), next)
      return next
    })
  }
  useEffect(() => {
    setFavs(readFavoriteCases(getAppMode()))
  }, [])
  function toggleFavorite(key: string) {
    setFavs((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      writeFavoriteCases(getAppMode(), next)
      return next
    })
  }
  const now = useMemo(() => new Date(), [])

  // 과목·단원·시험유형만 적용한 목록. 기간으로 몇 건이 빠졌는지 세려면 그 앞 단계가 필요하다
  const scoped = useMemo(
    () => filterCases(digest.groups, { subjects, units, examTypes, examMonths, examYears, now, origin: effectiveOrigin }),
    [digest.groups, subjects, units, examTypes, examMonths, examYears, now, effectiveOrigin]
  )
  // 검색은 필터 결과를 한 번 더 거른다. 단원 칩의 '있는 것'(availableUnits)은 scoped 로
  // 계산하므로, 타이핑하는 동안 칩이 사라지지는 않는다
  // 내 메모에 적어 둔 키워드로도 찾는다(요지에 없는 키워드를 메모해 두는 용도라서)
  const searchedAll = useMemo(() => {
    const found = searchCases(scoped, query)
    const q = query.replace(/\s+/g, '').toLowerCase()
    if (!q) return found
    const have = new Set(found.map((g) => g.key))
    const byMemo = scoped.filter((g) => !have.has(g.key) && memoText(caseMemos.memos, g.key).replace(/\s+/g, '').toLowerCase().includes(q))
    return byMemo.length > 0 ? scoped.filter((g) => have.has(g.key) || byMemo.includes(g)) : found
  }, [scoped, query, caseMemos.memos])
  // "즐겨찾기만"을 켜면 즐겨찾은 판례만 남긴다. 선고 시기(최근 N년)는 적용하지 않는다 —
  // 내가 골라 둔 판례가 기간 밖이라고 사라지면 즐겨찾기의 뜻이 없다
  const searched = useMemo(() => {
    let list = onlyFav ? searchedAll.filter((g) => favs.has(g.key)) : searchedAll
    if (onlySeen) list = list.filter((g) => seen.has(g.key))
    if (onlyMarked) list = list.filter((g) => g.questions.some((q) => noteMarks.has(q.id)))
    return list
  }, [searchedAll, onlyFav, favs, onlySeen, seen, onlyMarked, noteMarks])
  // 즐겨찾기·내 표시로 모아 볼 때는 내가 골라 둔 것이 기간 밖이라고 사라지면 뜻이 없다
  const effectiveYears = onlyFav || onlySeen || onlyMarked ? null : years
  const inRange = useMemo(
    () => filterCases(searched, { years: effectiveYears, subjects, units, examTypes, examMonths, examYears, now, origin: effectiveOrigin }),
    [searched, effectiveYears, subjects, units, examTypes, examMonths, examYears, now, effectiveOrigin]
  )
  // 선고일을 모르는 판례는 기간과 무관하게 늘 따로 보여준다 (숨기면 재파싱할지 정할 수 없다).
  // 사례형에만 나온 판례도 선고일이 없어 여기에 든다. 출제 횟수는 고른 칩 기준으로 센다
  // 칩(과목·단원·시험유형·회차·출제연도)을 골랐으면 출제 횟수도 그 조건에 드는 것만 센다. 카드의 숫자와 출제횟수순 정렬이 같은 숫자를 쓴다
  const counted = useMemo(
    () => withFilteredCounts(inRange, { subjects, units, examTypes, examMonths, examYears }),
    [inRange, subjects, units, examTypes, examMonths, examYears]
  )
  const dated = useMemo(() => sortCases(counted.filter((g) => g.year !== null), sort, effectiveOrigin), [counted, sort, effectiveOrigin])
  const undated = useMemo(() => sortCases(counted.filter((g) => g.year === null), sort, effectiveOrigin), [counted, sort, effectiveOrigin])
  // 출처 칩에 붙일 숫자 — 다른 조건(검색·과목·기간…)은 그대로 두고 칩만 바꿨을 때 보일 판례 수
  const originCounts = useMemo(() => {
    if (!unified) return null
    const shown = (o: CaseOrigin) => {
      const sc = filterCases(digest.groups, { subjects, units, examTypes, examMonths, examYears, now, origin: o })
      const se = searchCases(sc, query)
      let fv = onlyFav ? se.filter((g) => favs.has(g.key)) : se
      if (onlySeen) fv = fv.filter((g) => seen.has(g.key))
      if (onlyMarked) fv = fv.filter((g) => g.questions.some((q) => noteMarks.has(q.id)))
      return filterCases(fv, { years: effectiveYears, subjects, units, examTypes, examMonths, examYears, now, origin: o }).length
    }
    return { all: shown('all'), objective: shown('objective'), caseStudy: shown('caseStudy'), record: shown('record') }
  }, [unified, digest.groups, subjects, units, examTypes, examMonths, examYears, now, query, onlyFav, favs, onlySeen, seen, onlyMarked, noteMarks, effectiveYears])
  // 사례형 출처가 칩·필터 후보에 보태질 때(선택형 칩이면 예전과 같게 보태지 않는다)
  const caseStudyPool = useMemo(
    () =>
      effectiveOrigin === 'objective'
        ? []
        : scoped.flatMap((g) => g.sources.filter((s): s is Extract<CaseSource, { kind: 'caseStudy' }> => s.kind === 'caseStudy' && caseStudySourceIn(s, effectiveOrigin))),
    [scoped, effectiveOrigin]
  )
  const caseStudyProblems = useMemo(() => caseStudyProblemCount(digest.groups), [digest.groups])
  const recordProblems = useMemo(() => recordProblemCount(digest.groups), [digest.groups])
  const originTotal = useMemo(() => digest.groups.filter((g) => inOrigin(g, effectiveOrigin)).length, [digest.groups, effectiveOrigin])
  const hiddenByPeriod = searched.filter((g) => g.year !== null).length - dated.length
  // 지금 목록에 보이는 카드 (과목별 묶음에 같은 판례가 여러 번 나와도 한 번)
  const visibleKeys = useMemo(() => Array.from(new Set([...dated, ...undated].map((g) => g.key))), [dated, undated])
  // 보이는 목록이 바뀌면 떠 있던 '모두 펼칠까요?' 확인은 숫자가 맞지 않으니 거둔다
  useEffect(() => setConfirmExpandAll(null), [visibleKeys])

  /**
   * 과목을 고르지 않았으면 과목별로 나눠 세운다. 단원 분포와 같은 방식이고, 과목 순서도
   * 같은 상수(SUBJECT_UNITS 키 순서)를 쓴다.
   *
   * 한 판례가 여러 과목에서 인용됐으면 그 과목 섹션에 **모두** 넣는다. 하나로 몰아넣으면
   * "이 판례가 여러 과목에 걸쳐 나온다"는 사실이 사라진다 — 그게 이 화면의 값이다.
   * 과목을 고른 상태에서는 이미 좁혀 보는 중이므로 나누지 않고 평평하게 둔다
   */
  const bySubject = useMemo(() => {
    if (subjects.length > 0) return null
    // 기록형·사례형에만 나온 판례도 단원·같은 판례의 선택형 과목으로 정한 과목 섹션에 든다
    const subjOf = new Map(dated.map((g) => [g.key, subjectsOfCase(g, effectiveOrigin)] as const))
    const secs: { subject: string; cases: typeof dated }[] = (Object.keys(SUBJECT_UNITS) as Subject[])
      .map((subject) => ({ subject: subject as string, cases: dated.filter((g) => subjOf.get(g.key)?.includes(subject)) }))
      .filter((sec) => sec.cases.length > 0)
    // 과목을 못 정한 판례(기록형에만 나왔고 단원도 못 붙인 것)는 숨기지 않고 끝에 따로 모은다
    const rest = dated.filter((g) => (subjOf.get(g.key) ?? []).length === 0)
    if (rest.length > 0) secs.push({ subject: '과목 미분류', cases: rest })
    return secs
  }, [subjects, dated, effectiveOrigin])

  const availableUnits = useMemo(
    () => Array.from(new Set(scoped.flatMap((g) => g.units))),
    [scoped]
  )
  const availableSubjects = useMemo(() => {
    const groups = digest.groups.filter((g) => inOrigin(g, effectiveOrigin))
    const fromCaseStudy =
      effectiveOrigin === 'objective'
        ? []
        : groups.flatMap((g) => g.sources.flatMap((s) => (s.kind === 'caseStudy' && caseStudySourceIn(s, effectiveOrigin) ? caseStudySourceSubjects(g, s) : [])))
    // 기록형 칩에서는 기록형 출처의 과목만 — 같은 판례의 선택형 과목은 넣지 않는다
    const fromObjective = effectiveOrigin === 'record' ? [] : groups.flatMap((g) => g.subjects)
    return Array.from(new Set([...fromObjective, ...fromCaseStudy]))
  }, [digest.groups, effectiveOrigin])
  const availableExamTypes = useMemo(
    () =>
      Array.from(
        new Set([
          ...scoped.flatMap((g) => g.questions.map((q) => q.examType)),
          ...caseStudyPool.map((s): ExamType => (s.examType === '변시' ? '변호사시험' : '모의고사')),
        ])
      ),
    [scoped, caseStudyPool]
  )
  // 회차(6/8/10모)는 '모의고사' 문제들에서만 뽑는다. 파일명에서 월을 못 읽은 문제는 후보에서 빠진다
  const availableExamMonths = useMemo(() => {
    const found = new Set<6 | 8 | 10>()
    for (const g of scoped) {
      for (const q of g.questions) {
        if (q.examType !== '모의고사') continue
        const month = examMonthOf(q.sourceFile)
        if (month) found.add(month)
      }
    }
    for (const s of caseStudyPool) {
      const month = s.examType === '모의' ? Number(String(s.exam).split('.')[1]) : 0
      if (month === 6 || month === 8 || month === 10) found.add(month)
    }
    return EXAM_MONTH_OPTIONS.filter((label) => found.has(examMonthValue(label)))
  }, [scoped, caseStudyPool])
  // 출제연도는 변호사시험·모의고사 문제들의 실제 연도에서 뽑아 최신순으로 둔다.
  // 시험유형을 골랐으면 그 유형에 있는 연도만 후보가 된다. 연도를 못 읽은 문제는 후보에서 빠진다
  const availableExamYears = useMemo(() => {
    const found = new Set<number>()
    for (const g of scoped) {
      for (const q of g.questions) {
        if (examTypes.length > 0 && !examTypes.includes(q.examType)) continue
        if (q.year) found.add(q.year)
      }
    }
    for (const s of caseStudyPool) {
      if (examTypes.length > 0 && !examTypes.includes(s.examType === '변시' ? '변호사시험' : '모의고사')) continue
      if (s.year) found.add(s.year)
    }
    return Array.from(found)
      .sort((a, b) => b - a)
      .map(examYearLabel)
  }, [scoped, examTypes, caseStudyPool])

  // 출제연도 '최근 N개년': 후보 연도(최신순) 앞에서 N개를 고른다. 비어 있으면 전체이므로 '전체'는 선택을 비운다
  const RECENT_EXAM_YEARS = [1, 3, 5]
  const recentExamYears = (n: number) => availableExamYears.slice(0, n)
  const sameYears = (a: string[], b: string[]) => a.length === b.length && a.every((y) => b.includes(y))

  function handleExamTypesChange(next: ExamType[]) {
    setExamTypes(next)
    if (!next.includes('모의고사')) setExamMonths([])
  }

  function changeSubjects(next: string[]) {
    setSubjects(next)
    // 고른 과목에 없는 단원은 선택에서 뺀다. 남겨 두면 결과가 0건인데 이유가 안 보인다
    const allowed = new Set(
      (next.length > 0 ? next : Object.keys(SUBJECT_UNITS)).flatMap((s) => (SUBJECT_UNITS as Record<string, string[]>)[s] ?? [])
    )
    setUnits((prev) => prev.filter((u) => allowed.has(u)))
  }

  // ── 다른 판례로 넘어가기 ──
  // 목록에 보이면 그 카드를 펼쳐 그 자리로, 필터·검색에 가려져 있으면 필터를 풀고 그 판례만 찾아 보여준다.
  // 필터를 풀었을 때는 위에 "원래 목록으로" 버튼을 둔다
  const knownKeys = useMemo(() => new Set(digest.groups.map((g) => g.key)), [digest.groups])
  const [jumpBack, setJumpBack] = useState<{ label: string; restore: () => void } | null>(null)
  const pendingScroll = useRef<string | null>(null)
  const jumpApi = useMemo(
    () => ({
      has: (n: string) => knownKeys.has(normalizeCaseNumber(n)),
      go: (n: string) => {
        const key = normalizeCaseNumber(n)
        if (!knownKeys.has(key)) return
        setExpanded((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
        pendingScroll.current = key
        if (visibleKeys.includes(key)) {
          setScrollTick((t) => t + 1)
          return
        }
        const snap = { years, subjects, units, examTypes, examMonths, examYears, query, onlyFav, onlySeen, onlyMarked, origin }
        setJumpBack({
          label: n,
          restore: () => {
            setYears(snap.years); setSubjects(snap.subjects); setUnits(snap.units); setExamTypes(snap.examTypes)
            setExamMonths(snap.examMonths); setExamYears(snap.examYears); setQuery(snap.query)
            setOnlyFav(snap.onlyFav); setOnlySeen(snap.onlySeen); setOnlyMarked(snap.onlyMarked); setOrigin(snap.origin)
            setJumpBack(null)
          },
        })
        setYears(null); setSubjects([]); setUnits([]); setExamTypes([]); setExamMonths([]); setExamYears([])
        setOnlyFav(false); setOnlySeen(false); setOnlyMarked(false); setOrigin('all'); setQuery(n)
      },
    }),
    [knownKeys, visibleKeys, years, subjects, units, examTypes, examMonths, examYears, query, onlyFav, onlySeen, onlyMarked, origin]
  )
  const [scrollTick, setScrollTick] = useState(0)
  useEffect(() => {
    const key = pendingScroll.current
    if (!key || !visibleKeys.includes(key) || !expanded.has(key)) return
    const id = window.setTimeout(() => {
      const el = Array.from(document.querySelectorAll<HTMLElement>('[data-case-key]')).find((e) => e.dataset.caseKey === key)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        pendingScroll.current = null
      }
    }, 60)
    return () => window.clearTimeout(id)
  }, [visibleKeys, expanded, scrollTick])

  return (
    <NoteMarksContext.Provider value={noteMarks}>
    <SolvedIdsContext.Provider value={solvedIds}>
    <SourceLabelerContext.Provider value={sourceLabeler}>
    <FilterMatchContext.Provider value={filterMatcher}>
    <CaseMemoContext.Provider value={caseMemos}>
    <WrongNotesContext.Provider value={notesById}>
    <CaseJumpContext.Provider value={jumpApi}>
    <div className="space-y-4 max-w-2xl mx-auto">
      {jumpBack && (
        <div className="sticky top-0 z-10 flex items-center gap-2 rounded-lg border border-primary/40 bg-card px-3 py-2 text-xs shadow">
          <span className="text-foreground">‘{jumpBack.label}’로 이동하면서 필터를 풀었어요</span>
          <button onClick={jumpBack.restore} className="ml-auto text-primary font-medium hover:opacity-80">원래 목록으로</button>
          <button onClick={() => setJumpBack(null)} className="text-muted-foreground hover:text-foreground" aria-label="닫기">✕</button>
        </div>
      )}
      <div>
        <h2 className="text-lg font-bold text-foreground mb-1">기출판례</h2>
        <p className="text-sm text-muted-foreground">
          해설에 인용된 판례를 판례별로 모아, 많이 나온 순서로 보여줍니다.
        </p>
        {caseIndexError && (
          <p className="mt-1 text-[11px] text-muted-foreground">
            사례형 판례를 불러오지 못해 선택형 판례만 보여줍니다
          </p>
        )}
      </div>

      {digest.totalGroups === 0 ? (
        <div className="bg-card border border-border rounded-xl p-5 text-center space-y-1">
          <p className="text-sm text-foreground">아직 모인 판례가 없습니다</p>
          <p className="text-xs text-muted-foreground">
            판례는 PDF를 분석할 때 해설에서 함께 뽑습니다. 이 기능이 생기기 전에 분석한 문제집에는
            판례 정보가 없어, 다시 분석해야 여기에 쌓입니다.
          </p>
        </div>
      ) : (
        <>
          {/* 기간 — quiz-filter 의 "최근 N개년"과 같은 뜻이다 (올해 포함 N개 연도) */}
          <div className="bg-card border border-border rounded-xl p-4 space-y-3">
            {/* 검색을 맨 위에 둔다. 찾을 것이 정해져 있으면 필터를 거칠 이유가 없다.
                판례가 수백 건이라 글자마다 다시 걸러도 부담이 없어 디바운스는 두지 않았다 */}
            <div className="flex items-center gap-2">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="사건번호 · 요지 키워드 · 문제번호로 검색"
                className="flex-1 min-w-0 bg-muted border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/50"
              />
              {query.trim().length > 0 && (
                <button
                  onClick={() => setQuery('')}
                  className="shrink-0 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
                >
                  지우기
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setOnlyFav((v) => !v)}
                aria-pressed={onlyFav}
                className={`text-xs px-3 py-1 rounded-full border transition-colors ${
                  onlyFav
                    ? 'border-yellow-500 bg-yellow-500/15 text-yellow-700 dark:text-yellow-400'
                    : 'border-border text-muted-foreground hover:text-foreground hover:border-yellow-500/50'
                }`}
              >
                {onlyFav ? '★' : '☆'} 즐겨찾기만 보기 ({favs.size})
              </button>
              {onlyFav && <span className="text-[11px] text-muted-foreground">선고 시기와 상관없이 모아 봐요</span>}
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setOnlySeen((v) => !v)}
                aria-pressed={onlySeen}
                className={`text-xs px-3 py-1 rounded-full border transition-colors ${
                  onlySeen
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'border-border text-muted-foreground hover:text-foreground hover:border-emerald-500/50'
                }`}
              >
                ✓ 체크한 것만 보기 ({seen.size})
              </button>
              {onlySeen && <span className="text-[11px] text-muted-foreground">선고 시기와 상관없이 모아 봐요</span>}
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setOnlyMarked((v) => !v)}
                aria-pressed={onlyMarked}
                className={`text-xs px-3 py-1 rounded-full border transition-colors ${
                  onlyMarked
                    ? 'border-red-500 bg-red-500/10 text-red-600 dark:text-red-400'
                    : 'border-border text-muted-foreground hover:text-foreground hover:border-red-500/50'
                }`}
              >
                ✗ 내가 표시한 것만 보기 ({noteMarks.size}문제)
              </button>
              {onlyMarked && <span className="text-[11px] text-muted-foreground">틀림·헷갈림·찍음 문제가 인용한 판례예요</span>}
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-muted-foreground">선고 시기</label>
              <div className="flex gap-1.5">
                {PERIOD_OPTIONS.map((n) => (
                  <button
                    key={String(n)}
                    onClick={() => setYears(n)}
                    className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                      years === n
                        ? 'border-primary text-primary'
                        : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/40'
                    }`}
                  >
                    {periodLabel(n)}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">과목 (복수 선택)</label>
              <FilterChips
                // 어느 출처 칩에서나 일곱 과목이다. 기록형 판례는 단원·같은 판례의 선택형 과목으로 과목이 정해진다
                options={Object.keys(SUBJECT_UNITS)}
                selected={subjects}
                onChange={changeSubjects}
                available={availableSubjects}
              />
            </div>

            {/* 과목을 먼저 고르기 전에는 아무 칩도 '선택됨'으로 보이지 않는다.
                과목을 고르는 순간 — 아직 시험유형/회차를 직접 고르지 않았다면 — 한꺼번에
                전체 선택(allImplied) 상태로 자동 전환된다. 과목이 1차 게이트다 */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">시험 유형 (복수 선택)</label>
              {subjects.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  과목을 먼저 고르면 전체 선택 상태로 시작합니다
                </p>
              ) : examTypes.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  전체를 보고 있습니다 · 하나를 누르면 그것만 빠집니다
                </p>
              ) : null}
              <FilterChips
                options={EXAM_TYPES}
                selected={examTypes}
                onChange={handleExamTypesChange}
                available={availableExamTypes}
                allImplied={subjects.length > 0 && examTypes.length === 0}
              />
            </div>

            {/* 모의고사 회차(6/8/10모)는 과목을 고른 뒤, 모의고사가 범위 안에 있을 때(직접 골랐거나
                시험유형을 아무것도 안 골라 전체가 암묵적으로 포함된 때)만 보인다 */}
            {subjects.length > 0 && (examTypes.length === 0 || examTypes.includes('모의고사')) && (
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground">모의고사 회차 (복수 선택)</label>
                {examMonths.length === 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    전체를 보고 있습니다 · 하나를 누르면 그것만 빠집니다
                  </p>
                )}
                <FilterChips
                  options={[...EXAM_MONTH_OPTIONS]}
                  selected={examMonths}
                  onChange={setExamMonths}
                  available={availableExamMonths}
                  allImplied={examMonths.length === 0}
                />
              </div>
            )}

            {/* 출제연도: 변호사시험도 회차(1~N회) 대신 연도로 고른다. 문제 풀기 화면과 같은 방식 */}
            {subjects.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-muted-foreground">출제연도 (복수 선택)</label>
                  {availableExamYears.length > 0 && (
                    <div className="flex gap-1.5">
                      {RECENT_EXAM_YEARS.map((n) => {
                        // 후보가 N개보다 적으면 '최근 N개년'은 전체와 같다 — 그때는 눌러도 전체로 취급한다
                        const picked = recentExamYears(n)
                        const active = examYears.length > 0 && sameYears(examYears, picked)
                        return (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setExamYears(picked.length >= availableExamYears.length ? [] : picked)}
                            className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                              active
                                ? 'border-primary text-primary'
                                : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/40'
                            }`}
                          >
                            최근 {n}개년
                          </button>
                        )
                      })}
                      <button
                        type="button"
                        onClick={() => setExamYears([])}
                        className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                          examYears.length === 0
                            ? 'border-primary text-primary'
                            : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/40'
                        }`}
                      >
                        전체
                      </button>
                    </div>
                  )}
                </div>
                {availableExamYears.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">연도를 읽은 문제가 없습니다</p>
                ) : (
                  <>
                    {examYears.length === 0 && (
                      <p className="text-[11px] text-muted-foreground">
                        전체를 보고 있습니다 · 하나를 누르면 그것만 빠집니다
                      </p>
                    )}
                    <FilterChips
                      options={availableExamYears}
                      selected={examYears}
                      onChange={setExamYears}
                      allImplied={examYears.length === 0}
                    />
                  </>
                )}
              </div>
            )}

            {/* 단원은 고른 과목의 것만 보여준다. 과목을 안 고르면 일곱 과목의 단원이 한꺼번에
                쏟아져 고를 수가 없다 (지금 36개) */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">단원 (복수 선택)</label>
              {subjects.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">과목을 고르면 그 과목의 단원이 나옵니다</p>
              ) : (
                <div className="space-y-2.5">
                  {units.length === 0 && (
                    <p className="text-[11px] text-muted-foreground">
                      고른 과목의 단원 전체를 보고 있습니다 · 하나를 누르면 그 단원만 빠집니다
                    </p>
                  )}
                  {/* 과목마다 한 줄로 끊는다. 이어 붙이면 어느 단원이 어느 과목 것인지
                      이름만으로는 알 수 없다 */}
                  {subjects.filter((s) => s in SUBJECT_UNITS).map((s) => (
                    <div key={s} className="space-y-1">
                      <p className="text-[11px] text-muted-foreground">{s}</p>
                      <FilterChips
                        options={SUBJECT_UNITS[s as Subject] ?? []}
                        selected={units}
                        onChange={(next) => setUnits(mergeUnitSelection(s, units, next))}
                        available={availableUnits}
                        allImplied={selectedUnitsOf(s, units).length === 0}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <label className="text-xs font-medium text-muted-foreground">정렬</label>
              <div className="flex rounded-lg border border-border overflow-hidden text-[11px]">
                {([
                  { id: 'count' as const, label: '출제횟수순' },
                  { id: 'date' as const, label: '선고일순' },
                ]).map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => setSort(opt.id)}
                    className={`px-2 py-1 transition-colors ${
                      sort === opt.id
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 출처 칩 — 사례형·기록형 출처가 있을 때만 */}
          {originCounts && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="출처">
              {ORIGINS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => changeOrigin(o.id)}
                  aria-pressed={effectiveOrigin === o.id}
                  className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                    effectiveOrigin === o.id
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-muted text-muted-foreground border-border hover:border-primary/50'
                  }`}
                >
                  {o.label} <span className="tabular-nums opacity-80">{originCounts[o.id]}</span>
                </button>
              ))}
            </div>
          )}

          <p className="text-[11px] text-muted-foreground">
            판례 {originTotal}건 중 {dated.length + undated.length}건 표시 ·{' '}
            {casesSummaryTail(effectiveOrigin, digest.questionsWithCases, caseStudyProblems, recordProblems)}
            {/* 뺀 건수는 실제로 뺐을 때만 알린다 */}
            {effectiveYears !== null && hiddenByPeriod > 0 && ` · ${periodLabel(effectiveYears)}보다 오래된 판례 ${hiddenByPeriod}건은 뺐습니다`}
          </p>
          {/* 기록형 판례번호를 같은 선고일의 판례에 맞춰 고쳤을 때 알린다 */}
          {recordCorrections.length > 0 && (
            <details className="text-[11px] text-muted-foreground">
              <summary className="cursor-pointer hover:text-foreground">
                기록형 판례번호 {recordCorrections.length}건을 같은 날 선고된 판례에 맞춰 자동 정정했어요
              </summary>
              <ul className="mt-1 space-y-0.5 pl-4 list-disc">
                {recordCorrections.map((c) => (
                  <li key={c.from}>
                    {c.from} → <span className="text-foreground">{c.to}</span> ({c.date.replace(/-/g, '.')} 선고
                    {c.basis === 'known' ? ', 판례 목록의 번호에 맞춤' : ', 기록형 카드에서 더 많이 나온 번호에 맞춤'})
                  </li>
                ))}
              </ul>
            </details>
          )}

          {/* 모두 펼치기/접기 — 지금 목록에 보이는 카드에만. 많으면(50장 초과) 한 번 묻고 펼친다 */}
          {visibleKeys.length > 0 && (
            <div className="flex flex-wrap items-center justify-end gap-2 text-[11px]">
              {confirmExpandAll !== null ? (
                <>
                  <span className="text-muted-foreground">{confirmExpandAll}개 카드를 모두 펼칠까요?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded((prev) => setVisibleExpanded(prev, visibleKeys, true))
                      setConfirmExpandAll(null)
                    }}
                    className="text-primary hover:underline"
                  >
                    펼치기
                  </button>
                  <button type="button" onClick={() => setConfirmExpandAll(null)} className="text-muted-foreground hover:text-foreground">
                    취소
                  </button>
                </>
              ) : allVisibleExpanded(expanded, visibleKeys) ? (
                <button
                  type="button"
                  onClick={() => {
                    if (openId && visibleKeys.some((k) => openId.startsWith(`${k}|`))) setOpenId(null)
                    setExpanded((prev) => setVisibleExpanded(prev, visibleKeys, false))
                  }}
                  className="text-muted-foreground hover:text-foreground"
                >
                  모두 접기
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const n = expandAllNeedsConfirm(visibleKeys)
                    if (n !== null) setConfirmExpandAll(n)
                    else setExpanded((prev) => setVisibleExpanded(prev, visibleKeys, true))
                  }}
                  className="text-muted-foreground hover:text-foreground"
                >
                  모두 펼치기
                </button>
              )}
            </div>
          )}

          <div className="space-y-2">
            {/* 선고일 미상 판례는 아래에 따로 나오므로, 그것까지 없을 때만 '없다'고 적는다 */}
            {dated.length === 0 && undated.length === 0 && (
              <p className="text-xs text-muted-foreground">
                {query.trim()
                  ? '검색 결과가 없습니다'
                  : onlyFav && favs.size === 0
                    ? '즐겨찾기한 판례가 없습니다. 판례 카드 왼쪽의 ☆를 눌러 추가하세요'
                    : onlySeen && seen.size === 0
                      ? '체크한 판례가 없습니다. 판례 카드 왼쪽의 체크 칸을 눌러 추가하세요'
                      : onlyMarked && noteMarks.size === 0
                      ? '틀리거나 헷갈림·찍음으로 표시한 문제가 아직 없습니다'
                      : '고른 조건에 해당하는 판례가 없습니다'}
              </p>
            )}
            {bySubject
              ? bySubject.map((sec) => (
                  <div key={sec.subject} className="space-y-2 pt-1">
                    {/* 이 줄이 목록을 과목으로 가르는 유일한 표시다. 카드 제목(요지)보다
                        작으면 어느 과목을 보고 있는지가 스크롤 중에 사라진다 */}
                    <p className="text-sm font-semibold text-foreground">
                      {sec.subject}{' '}
                      <span className="text-xs font-normal text-muted-foreground tabular-nums">
                        {sec.cases.length}건
                      </span>
                    </p>
                    {sec.cases.map((g) => (
                      <CaseCard
                        key={`${sec.subject}|${g.key}`}
                        group={g}
                        allQuestions={questions}
                        openId={openId}
                        onOpen={setOpenId}
                        favorite={favs.has(g.key)}
                        onToggleFavorite={toggleFavorite} seen={seen.has(g.key)} onToggleSeen={toggleSeen} origin={effectiveOrigin} unified={unified} onOpenCaseCard={onOpenCaseCard} onOpenRecordCard={onOpenRecordCard} expanded={expanded.has(g.key)} onToggleExpand={() => toggleCard(g.key)}
                      />
                    ))}
                  </div>
                ))
              : dated.map((g) => (
                  <CaseCard key={g.key} group={g} allQuestions={questions} openId={openId} onOpen={setOpenId} favorite={favs.has(g.key)} onToggleFavorite={toggleFavorite} seen={seen.has(g.key)} onToggleSeen={toggleSeen} origin={effectiveOrigin} unified={unified} onOpenCaseCard={onOpenCaseCard} onOpenRecordCard={onOpenRecordCard} expanded={expanded.has(g.key)} onToggleExpand={() => toggleCard(g.key)} />
                ))}
          </div>

          {/* 선고일을 모르는 판례는 숨기지 않는다. 몇 건이 그런지 보여야 재파싱할지 정할 수 있다 */}
          {undated.length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="text-xs text-muted-foreground">
                선고일 미상 {undated.length}건
                <span className="text-[11px]">
                  {effectiveOrigin === 'objective'
                    ? ' — 해설에 선고일이 적혀 있지 않아 연도를 알 수 없습니다'
                    : ' — 사례형에만 나온 판례 등 선고일을 알 수 없는 판례입니다 · 선고 시기 필터와 상관없이 늘 보입니다'}
                </span>
              </p>
              {undated.map((g) => (
                <CaseCard key={g.key} group={g} allQuestions={questions} openId={openId} onOpen={setOpenId} favorite={favs.has(g.key)} onToggleFavorite={toggleFavorite} seen={seen.has(g.key)} onToggleSeen={toggleSeen} origin={effectiveOrigin} unified={unified} onOpenCaseCard={onOpenCaseCard} onOpenRecordCard={onOpenRecordCard} expanded={expanded.has(g.key)} onToggleExpand={() => toggleCard(g.key)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
    </CaseJumpContext.Provider>
    </WrongNotesContext.Provider>
    </CaseMemoContext.Provider>
    </FilterMatchContext.Provider>
    </SourceLabelerContext.Provider>
    </SolvedIdsContext.Provider>
    </NoteMarksContext.Provider>
  )
}
