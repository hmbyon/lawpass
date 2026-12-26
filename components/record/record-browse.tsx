'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getAppMode } from '@/lib/appMode'
import { fetchAllRecordCards } from '@/lib/firebaseServices/caseStudy'
import { cardsWithSubject, type RecordCard } from '@/lib/record/cardStorage'
import { cardYear, sortCardsForList, subjectGroupsOfCards, yearOptionsOf } from '@/lib/record/drillProgress'
import { examKey } from '@/lib/record/notes'
import { KIND_CHIPS, KIND_OF } from '@/lib/caseStudy/group'
import { FilterChips } from '@/components/filter-chips'
import { ExamFilterCards, LABEL, SECTION } from '@/components/case-study/exam-filter'
import { AnswerMemo } from '@/components/answer-memo'
import { chip } from '@/components/record/notes-viewer'
import { AnswerPad, AnswerPadButton, padShiftStyle, useAnswerPad } from '@/components/answer-pad'
import { CardAnswerBody, NoteHtml } from '@/components/record/drill-view'
import { HighlightedTextbook } from '@/components/record/textbook-highlight'

type SortMode = '회차별' | '과목별'

const BTN = 'text-xs border border-border rounded-lg px-2.5 py-1 transition-colors hover:border-foreground/30 disabled:opacity-40'

// 변시·모의 배지 색 — 사례형 답안·목차(case-index-view)의 KIND_CHIP 과 같다
const KIND_CHIP: Record<string, string> = {
  변시: 'border-primary/30 bg-primary/10 text-primary',
  모의: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
}

// 회차 제목: '2022년 제11회 변호사시험', '2024년 6월 모의'
function examTitle(kind: string, exam: number | string): string {
  if (kind === '변시') return `${2011 + Number(exam)}년 제${exam}회 변호사시험`
  const [y, m] = String(exam).split('.')
  return `20${y}년 ${m}월 모의`
}

const cardName = (c: RecordCard) => (c.subject ? `${c.subject} · ${c.label}` : c.label)

function KindBadge({ kind }: { kind: string }) {
  return (
    <span className={`shrink-0 rounded px-1 py-px text-[10px] font-semibold leading-none border ${KIND_CHIP[kind] ?? ''}`}>{kind}</span>
  )
}

// 목록 한 줄 — 앞 칩은 회차별에서는 과목, 과목별에서는 회차
function CardRow({ c, lead, onOpen }: { c: RecordCard; lead: string; onOpen: () => void }) {
  return (
    <li>
      <button onClick={onOpen} className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/50">
        <span className="mt-px w-[4.5rem] shrink-0 text-[11px] font-semibold tabular-nums text-primary">{lead}</span>
        <span className="min-w-0 flex-1 text-[13px] leading-snug text-foreground">
          {c.title}
          {c.note && <span className="ml-1.5 text-[11px] text-yellow-400">{c.note}</span>}
        </span>
        {c.textbook && (
          <span className="mt-px shrink-0 rounded border border-border px-1 py-px text-[10px] leading-none text-muted-foreground">교재 답안</span>
        )}
      </button>
    </li>
  )
}

/**
 * 기록형 답안·목차 — 사례형 '답안·목차'처럼 카드를 과목·회차로 찾아 정답(교재 답안/정리 표)만 바로 본다.
 * 직접 써 보는 칸이나 채점은 없다(그건 문제 풀기)
 */
export function RecordBrowse({
  isAdmin,
  active,
  request,
  onRequestDone,
}: {
  isAdmin: boolean
  active: boolean
  // 판례 화면에서 '이 카드를 열어 달라'는 요청. nonce 로 같은 카드도 다시 열 수 있다
  request?: { cardId: string; nonce: number } | null
  onRequestDone?: () => void
}) {
  const [cards, setCards] = useState<RecordCard[] | undefined>(undefined) // undefined = 불러오는 중
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortMode>('회차별')
  const [group, setGroup] = useState<string | null>(null) // 시험 과목(공법·민사법·형사법). null = 전체
  const [kinds, setKinds] = useState<string[]>([])
  const [years, setYears] = useState<string[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  // 교재 답안이 있는 카드는 그것부터 보인다(문제 풀기의 정답 화면과 같다)
  const [ansView, setAnsView] = useState<'textbook' | 'table'>('textbook')
  const listScroll = useRef(0)
  // 영구 그림판(필기) — 문제 풀기·사례형과 같은 것. 카드마다 같은 키(record-card:{id})라 문제 풀기에서 쓴 필기도 여기서 보인다
  const pad = useAnswerPad()

  const load = useCallback(() => {
    setCards(undefined)
    setLoadError('')
    fetchAllRecordCards(getAppMode())
      .then((docs) => setCards(cardsWithSubject(docs)))
      .catch((e: Error) => setLoadError(e.message || '불러오지 못했습니다'))
  }, [])
  useEffect(load, [load])

  const all = useMemo(() => sortCardsForList(cards ?? []), [cards])
  const groups = useMemo(() => subjectGroupsOfCards(all), [all])
  const yearOptions = useMemo(() => yearOptionsOf(all), [all])

  // 보이는 순서대로 — 회차별은 정렬된 그대로, 과목별은 과목 묶음 순서로 다시 모은다(묶음 안은 회차 순 그대로)
  const shown = useMemo(() => {
    const picked = kinds.map((k) => KIND_OF[k])
    const allKinds = picked.length === 0 || picked.length === KIND_CHIPS.length
    const q = query.trim().toLowerCase()
    const inGroup = group === null ? null : new Set(groups.find((g) => g.label === group)?.subjects ?? [])
    const list = all.filter((c) => {
      const year = cardYear(c)
      return (
        (!inGroup || inGroup.has(c.subject ?? '')) &&
        (allKinds || picked.includes(c.exam?.kind)) &&
        (years.length === 0 || (year !== null && years.includes(year))) &&
        (!q || `${c.title} ${c.label} ${c.subject ?? ''} ${c.note ?? ''}`.toLowerCase().includes(q))
      )
    })
    if (sort === '회차별') return list
    const rank = new Map(groups.flatMap((g) => g.subjects).map((s, i) => [s, i]))
    return list
      .map((c, i) => ({ c, i }))
      .sort((a, b) => (rank.get(a.c.subject ?? '') ?? 99) - (rank.get(b.c.subject ?? '') ?? 99) || a.i - b.i)
      .map((x) => x.c)
  }, [all, groups, group, kinds, years, query, sort])

  // 요청이 오면(카드를 다 읽은 뒤) 칩·검색을 비우고 그 카드를 연다 — 필터에 가려지면 열리지 않기 때문이다
  const requestNonce = request?.nonce
  useEffect(() => {
    if (!request || !cards) return
    setQuery('')
    setGroup(null)
    setKinds([])
    setYears([])
    setAnsView('textbook')
    if (cards.some((c) => c.id === request.cardId)) {
      setOpenId(request.cardId)
      window.scrollTo({ top: 0 })
    }
    onRequestDone?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestNonce, cards])

  const pos = openId ? shown.findIndex((c) => c.id === openId) : -1
  const open = pos >= 0 ? shown[pos] : null
  const prev = pos > 0 ? () => setOpenId(shown[pos - 1].id) : undefined
  const next = pos >= 0 && pos < shown.length - 1 ? () => setOpenId(shown[pos + 1].id) : undefined

  function openCard(id: string) {
    if (!openId) listScroll.current = window.scrollY
    setAnsView('textbook')
    setOpenId(id)
    window.scrollTo({ top: 0 })
  }
  function back() {
    setOpenId(null)
    requestAnimationFrame(() => window.scrollTo({ top: listScroll.current }))
  }
  // 이전·다음 카드로 넘어가도 교재 답안부터 보인다
  const moveTo = (fn?: () => void) => () => {
    fn?.()
    setAnsView('textbook')
    window.scrollTo({ top: 0 })
  }

  // ← → 키로 카드 넘기기. 입력창에 포커스가 있으면 건드리지 않는다(사례형 답안·목차와 같다)
  const keys = useRef<{ prev?: () => void; next?: () => void }>({})
  keys.current = { prev, next }
  // 숨겨진 탭(다른 탭을 보는 중)에서는 키를 받지 않는다
  const listening = !!open && active
  useEffect(() => {
    if (!listening) return
    function onKey(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable="true"]')) return
      const fn = e.key === 'ArrowLeft' ? keys.current.prev : e.key === 'ArrowRight' ? keys.current.next : undefined
      if (!fn) return
      e.preventDefault()
      fn()
      setAnsView('textbook')
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [listening])

  if (loadError) {
    return (
      <div className={`${SECTION} text-xs text-muted-foreground`}>
        <p>카드를 불러오지 못했습니다 ({loadError})</p>
        <button onClick={load} className={BTN}>다시 시도</button>
      </div>
    )
  }
  if (cards === undefined) return <p className="text-center text-xs text-muted-foreground py-8 animate-pulse">불러오는 중…</p>
  if (cards.length === 0) {
    return (
      <p className="text-center text-xs text-muted-foreground py-8">
        {isAdmin ? '가져오기에서 카드 파일을 올려 주세요' : '아직 올라온 기록형 카드가 없습니다'}
      </p>
    )
  }

  // ── 카드 한 장 — 정답만 ──────────────────────────────────
  if (open) {
    return (
      <div className="case-study space-y-5 max-w-2xl mx-auto" style={padShiftStyle(pad, false)}>
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
          <button onClick={back} className={`${BTN} text-muted-foreground`}>← 목록</button>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{cardName(open)}</span>
          <AnswerPadButton pad={pad} padKey={active ? open.id : null} />
          <span className="tabular-nums text-sm font-semibold text-foreground">
            {pos + 1} / {shown.length}
          </span>
        </div>
        <div className={SECTION}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="shrink-0 rounded-md border border-primary bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
              {cardName(open)}
            </span>
            {open.note && <span className="text-[11px] text-yellow-400">{open.note}</span>}
          </div>
          {open.parties && <NoteHtml html={open.parties} />}
          <p className="text-sm font-bold text-foreground">{open.title}</p>
        </div>
        {/* 영구 메모 — 문제 풀기 정답 화면과 같은 메모 키라 두 화면에서 같은 메모가 보인다 */}
        <AnswerMemo memoKey={`record-card:${open.id}`}>
          {({ button, panel }) => (
            <div className={SECTION}>
              <div className="flex items-center">
                <label className={LABEL}>정답</label>
                <span className="ml-auto">{button}</span>
              </div>
              {panel}
              {open.textbook && (
                <div className="flex flex-wrap items-center gap-2">
                  <button className={chip(ansView === 'textbook')} onClick={() => setAnsView('textbook')}>교재 답안</button>
                  <button className={chip(ansView === 'table')} onClick={() => setAnsView('table')}>정리 표</button>
                </div>
              )}
              {/* 교재 답안은 형광펜·✨ 펜 자동표시(영구)를 쓸 수 있게 따로 그린다. 정리 표는 표 그대로 */}
              {open.textbook && ansView === 'textbook' ? (
                <div className="record-note space-y-1">
                  <HighlightedTextbook cardId={open.id} blocks={open.textbook.blocks} />
                  <p className="pt-2 text-xs text-muted-foreground">출처: {open.textbook.source}</p>
                </div>
              ) : (
                <CardAnswerBody card={open} view={ansView} />
              )}
            </div>
          )}
        </AnswerMemo>
        <div className="flex flex-wrap items-center gap-2">
          <button className={BTN} disabled={!prev} onClick={moveTo(prev)}>← 이전 카드</button>
          <span className="ml-auto" />
          <button className={BTN} disabled={!next} onClick={moveTo(next)}>다음 카드 →</button>
        </div>
        {/* 숨겨진 탭에서는 그림판을 띄우지 않는다(붙박이 패널이 다른 탭 위에 남지 않게) */}
        <AnswerPad pad={pad} padKey={active ? `record-card:${open.id}` : null} label={`${cardName(open)} 그림판`} />
      </div>
    )
  }

  // ── 목록 ────────────────────────────────────────────────
  // 회차별: 유형 구획 → 회차 → 카드(과목 순). 과목별: 과목 구획 → 카드(회차 순)
  const sections: { key: string; head: React.ReactNode; cards: RecordCard[]; lead: (c: RecordCard) => string; band?: string }[] = []
  if (sort === '회차별') {
    for (const c of shown) {
      const key = examKey(c.exam)
      const last = sections[sections.length - 1]
      if (last && last.key === key) last.cards.push(c)
      else {
        const prevKind = last?.cards[0]?.exam?.kind
        sections.push({
          key,
          band: prevKind !== c.exam?.kind ? (c.exam?.kind === '변시' ? '변호사시험' : '법전협 모의고사') : undefined,
          head: (
            <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <KindBadge kind={c.exam?.kind} />
              {examTitle(c.exam?.kind, c.exam?.exam)}
            </h3>
          ),
          cards: [c],
          lead: (x) => x.subject ?? '',
        })
      }
    }
  } else {
    for (const c of shown) {
      const key = c.subject ?? ''
      const last = sections[sections.length - 1]
      if (last && last.key === key) last.cards.push(c)
      else
        sections.push({
          key,
          head: <h2 className="mb-2 text-lg font-extrabold text-foreground pb-1.5 border-b-2 border-primary">{key || '과목 없음'}</h2>,
          cards: [c],
          lead: (x) => x.label,
        })
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-foreground mb-1">답안·목차</h2>
        <p className="text-sm text-muted-foreground">기록형 모범답안(교재 답안·정리 표)을 과목·회차별로 찾아봅니다.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="제목 · 회차(예: 변시 13회)로 검색"
          className="min-w-0 flex-1 basis-56 bg-muted border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/50"
        />
        <FilterChips<SortMode> options={['회차별', '과목별']} selected={[sort]} single onChange={(s) => setSort(s[0] ?? sort)} />
      </div>
      {/* 과목 — 기록형은 민사·형사·공법이 곧 과목이라 하위 과목 칩 없이 묶음 버튼만 둔다(문제 풀기와 같다) */}
      <div className={SECTION}>
        <label className={LABEL}>과목</label>
        <div className={`grid gap-2 items-start ${groups.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {groups.map((g) => (
            <button
              key={g.label}
              onClick={() => setGroup(group === g.label ? null : g.label)}
              className={`w-full py-1.5 rounded-lg text-xs font-medium border transition-all ${
                group === g.label
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-muted text-muted-foreground border-border hover:border-primary/40'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>
      <ExamFilterCards kinds={kinds} setKinds={setKinds} years={years} setYears={setYears} yearOptions={yearOptions} />

      {shown.length === 0 && <p className="text-center text-xs text-muted-foreground py-8">조건에 맞는 카드가 없습니다</p>}

      {sections.map((s, i) => (
        <section key={`${s.key}-${i}`} className={s.band && i > 0 ? 'pt-4' : undefined}>
          {s.band && <h2 className="mb-3 text-base font-bold text-foreground pb-1.5 border-b-2 border-primary">{s.band}</h2>}
          {s.head}
          <ul className="bg-card border border-border rounded-xl overflow-hidden divide-y divide-border mb-4">
            {s.cards.map((c) => (
              <CardRow key={c.id} c={c} lead={s.lead(c)} onOpen={() => openCard(c.id)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
