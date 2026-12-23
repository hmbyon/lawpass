'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getAppMode } from '@/lib/appMode'
import { fetchNoteDoc, fetchNotesIndex } from '@/lib/firebaseServices/caseStudy'
import { sanitizeNote } from '@/lib/record/sanitizeNote'
import { equalizeSpanRows } from '@/lib/record/tableRows'
import {
  clampSpan, notePartsOf, noteSubjects, partLabel, isUntitledItem, alignClass, cellBgClass,
  isBoxTable, tableSizeClass, itemPassesExamFilter, examChipsForFilter, subsForFilter, noteYearOptions, paragraphClass, paragraphPadding, paragraphFirstLineEm, splitTitleTag, isNumberedHeading, type NoteBlock, type NoteDoc, type NoteItem, type NotesIndex,
} from '@/lib/record/notes'
import { ExamFilterCards } from '@/components/case-study/exam-filter'
import { AnswerMemo } from '@/components/answer-memo'
import { AnswerPad, AnswerPadButton, padShiftStyle, useAnswerPad } from '@/components/answer-pad'

export type TableBlock = Extract<NoteBlock, { t: 'table' }>

// 정리본 표. 기재례 박스가 아닌 표는 여러 행에 걸친 칸의 높이를 걸친 행들이 균등하게 나눠 갖게 맞춘다
// (tr 높이 인라인 style 만 더한다). 폭이 바뀌면 줄바꿈이 달라지므로 다시 맞추고, 높이 변화에는 반응하지 않는다
export function NoteTable({ b }: { b: TableBlock }) {
  const ref = useRef<HTMLDivElement>(null)
  const box = isBoxTable(b)
  useLayoutEffect(() => {
    const wrap = ref.current
    const table = wrap?.querySelector('table')
    if (box || !wrap || !table) return
    const run = () => equalizeSpanRows(table)
    run()
    let width = wrap.getBoundingClientRect().width
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0
      if (w === width) return
      width = w
      run()
    })
    ro.observe(wrap)
    let alive = true
    document.fonts?.ready.then(() => {
      if (alive) run()
    })
    return () => {
      alive = false
      ro.disconnect()
    }
  }, [b, box])
  return (
    <div ref={ref} className="overflow-x-auto my-2">
      {/* 1열 표는 기재례 박스다 — 배경은 표(상자) 안쪽 셀에만 */}
      <table className={`border-collapse ${tableSizeClass(b)} ${box ? 'note-box' : ''}`}>
        <tbody>
          {(Array.isArray(b.rows) ? b.rows : []).map((row, r) => (
            <tr key={r}>
              {(Array.isArray(row) ? row : []).map((cell, c) => (
                <td
                  key={c}
                  colSpan={clampSpan(cell?.cs)}
                  rowSpan={clampSpan(cell?.rs)}
                  className={`border border-border px-2 py-1 align-top ${cellBgClass(cell?.bg)}`}
                  dangerouslySetInnerHTML={{ __html: sanitizeNote(cell?.h ?? '') }}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// 정리본 html 은 sanitizeNote 출력만 dangerouslySetInnerHTML 에 넣는다
export function Blocks({ blocks }: { blocks: NoteBlock[] }) {
  return (
    <>
      {(blocks ?? []).map((b, i) =>
        b?.t === 'table' ? (
          <NoteTable key={i} b={b} />
        ) : (
          <p
            key={i}
            className={`note-p text-sm leading-relaxed ${alignClass(b?.al)} ${paragraphClass(b)} ${isNumberedHeading(b) ? 'note-num' : ''}`}
            style={{
              paddingLeft: `${paragraphPadding(b)}rem`,
              ...(paragraphFirstLineEm(b) > 0 && { textIndent: `${paragraphFirstLineEm(b)}em` }),
            }}
            dangerouslySetInnerHTML={{ __html: sanitizeNote(b?.h ?? '') }}
          />
        )
      )}
    </>
  )
}

function ItemBody({ body, subs = body.subs }: { body: NoteItem; subs?: NoteItem['subs'] }) {
  return (
    <>
      <Blocks blocks={body.blocks} />
      {(subs ?? []).map((s, i) => (
        <div key={i} className="pt-2 space-y-1">
          <p className="text-sm font-semibold">{s.title}</p>
          <Blocks blocks={s.blocks} />
        </div>
      ))}
    </>
  )
}

export const chip = (on: boolean) =>
  `px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
    on ? 'bg-primary text-primary-foreground border-primary' : 'bg-muted text-muted-foreground border-border hover:border-primary/50'
  }`

/**
 * 기록형 정리본 열람. 색인으로 과목·부·항목 목록과 기출 항목의 회차 칩을 그리고,
 * 부를 고르면 그 부의 문서를 한 번만 읽어 둔다(부 단위 캐시) — 항목을 펼치면 여기서 본문을 꺼내 보인다
 */
export function NotesViewer() {
  const [index, setIndex] = useState<NotesIndex | null | undefined>(undefined) // undefined = 불러오는 중
  const [indexError, setIndexError] = useState('')
  const [docs, setDocs] = useState<Record<string, NoteDoc | null | 'error' | 'loading'>>({})
  const [subject, setSubject] = useState<string | null>(null)
  const [partId, setPartId] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  // 기출 항목에서 고른 회차 칩 (항목 id → 회차 키 하나). 없으면 소항목 전체
  const [examPick, setExamPick] = useState<Record<string, string>>({})
  // 시험 유형·연도 필터 — 사례형 답안·목차와 같다. 비어 있으면 전체. 걸리면 기출 항목만, 통과하는 회차의 소항목만 보인다
  const [kinds, setKinds] = useState<string[]>([])
  const [years, setYears] = useState<string[]>([])
  // 영구 그림판(선학습과 같은 것) — 가장 최근에 펼친 항목에 붙는다. 다른 항목을 펼치면 그 항목의 그림으로 넘어간다
  const pad = useAnswerPad()
  const [padItemId, setPadItemId] = useState<string | null>(null)
  useEffect(() => {
    if (openId) setPadItemId(openId)
  }, [openId])

  const loadIndex = useCallback(() => {
    setIndex(undefined)
    setIndexError('')
    fetchNotesIndex(getAppMode())
      .then(setIndex)
      .catch((e: Error) => setIndexError(e.message || '불러오지 못했습니다'))
  }, [])
  useEffect(loadIndex, [loadIndex])

  const subjects = useMemo(() => (index ? noteSubjects(index) : []), [index])
  const curSubject = subject && subjects.includes(subject) ? subject : subjects[0] ?? null
  const parts = useMemo(() => (index && curSubject ? notePartsOf(index, curSubject) : []), [index, curSubject])
  const part = parts.find((p) => p.id === partId) ?? parts[0] ?? null
  const allItems = part?.items ?? []
  const items = useMemo(() => allItems.filter((it) => itemPassesExamFilter(it, kinds, years)), [allItems, kinds, years])
  const yearOptions = useMemo(() => (index && curSubject ? noteYearOptions(index, curSubject) : []), [index, curSubject])

  const loadDoc = useCallback((id: string) => {
    setDocs((d) => ({ ...d, [id]: 'loading' }))
    fetchNoteDoc(getAppMode(), id)
      .then((doc) => setDocs((d) => ({ ...d, [id]: doc })))
      .catch(() => setDocs((d) => ({ ...d, [id]: 'error' })))
  }, [])
  const partDocState = part ? docs[part.id] : undefined
  useEffect(() => {
    if (part && partDocState === undefined) loadDoc(part.id)
  }, [part, partDocState, loadDoc])
  const partDoc = partDocState && typeof partDocState === 'object' ? partDocState : null

  function chooseSubject(s: string) {
    setSubject(s)
    setPartId(null)
    setOpenId(null)
  }

  if (indexError) {
    return (
      <div className="bg-card border border-border rounded-xl p-4 text-xs text-muted-foreground space-y-2">
        <p>정리본 색인을 불러오지 못했습니다 ({indexError})</p>
        <button onClick={loadIndex} className="text-primary hover:underline">다시 시도</button>
      </div>
    )
  }
  if (index === undefined) return <p className="text-xs text-muted-foreground">정리본을 불러오는 중…</p>
  if (!index || !Array.isArray(index.docs) || index.docs.length === 0) {
    return (
      <div className="bg-card border border-border rounded-xl p-4 text-xs text-muted-foreground">
        정리본이 아직 올라오지 않았어요. 가져오기 탭에서 올려주세요
      </div>
    )
  }

  const padItem = padItemId ? allItems.find((x) => x.id === padItemId) ?? null : null
  return (
    <div className="space-y-4" style={padShiftStyle(pad, true)}>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="과목">
        {subjects.map((s) => (
          <button key={s} type="button" onClick={() => chooseSubject(s)} aria-pressed={s === curSubject} className={chip(s === curSubject)}>
            {s}
          </button>
        ))}
        <AnswerPadButton pad={pad} padKey={padItem?.id ?? null} className="ml-auto" />
      </div>

      {parts.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="부">
          {parts.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPartId(p.id)
                setOpenId(null)
              }}
              aria-pressed={p.id === part?.id}
              className={chip(p.id === part?.id)}
            >
              {partLabel(p.part)}
            </button>
          ))}
        </div>
      )}

      <ExamFilterCards kinds={kinds} setKinds={setKinds} years={years} setYears={setYears} yearOptions={yearOptions} />

      {partDocState === 'error' && part && (
        <p className="text-xs text-muted-foreground">
          {partLabel(part.part)} 문서를 불러오지 못했습니다 ·{' '}
          <button onClick={() => loadDoc(part.id)} className="text-primary hover:underline">다시 시도</button>
        </p>
      )}
      {partDocState === null && <p className="text-xs text-muted-foreground">이 부의 문서가 아직 올라오지 않았습니다</p>}

      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{allItems.length > 0 ? '조건에 맞는 항목이 없습니다' : '항목이 없습니다'}</p>
      ) : (
        <div className="space-y-2">
          {items.map((it) => {
            const body = partDoc?.items?.find((x) => x.id === it.id)
            const loading = partDocState === 'loading' || partDocState === undefined
            // 제목이 빈 항목은 머리줄 없이 본문을 펼쳐 둔다
            if (isUntitledItem(it)) {
              return (
                <div key={it.id} className="bg-card border border-border rounded-xl">
                  <div className="record-note p-3 space-y-1 text-foreground">
                    {loading ? (
                      <p className="text-xs text-muted-foreground">불러오는 중…</p>
                    ) : body ? (
                      <ItemBody body={body} />
                    ) : null}
                  </div>
                </div>
              )
            }
            const open = openId === it.id
            const toggle = () => setOpenId(open ? null : it.id)
            // 필터에서 빠진 회차 칩을 고른 채 남아 있으면 고르지 않은 것으로 본다
            const chips = examChipsForFilter(it, kinds, years)
            const picked = chips.includes(examPick[it.id]) ? examPick[it.id] : undefined
            // 제목 끝 회차 괄호 "(14회, 7회 변시 / 26.10모)" 는 떼어 제목 옆 스티커들로 (표시 전용)
            const { text: titleText, tags: titleTags } = splitTitleTag(it.title)
            // 기출 항목의 회차 칩: 누르면 펼치고 그 회차 소항목만, 다시 누르면 해제(전체)
            const pickExam = (k: string) => {
              setOpenId(it.id)
              setExamPick((m) => {
                const next = { ...m }
                if (next[it.id] === k) delete next[it.id]
                else next[it.id] = k
                return next
              })
            }
            return (
              // 영구 메모 — 선택형처럼 머리줄 오른쪽 🖊️ 로 열고, 쓴 메모는 머리줄 바로 밑에 따로 보인다
              <AnswerMemo key={it.id} memoKey={`record-note:${it.id}`} panelClassName="px-3 pb-2">
                {({ button, panel }) => (
              <div className="bg-card border border-border rounded-xl">
                {/* 제목 토글·회차 칩·▸ 는 서로 다른 형제 버튼이다 (버튼 안에 버튼을 두지 않는다) */}
                <div className="p-3 flex flex-wrap items-center gap-1.5">
                  <button type="button" aria-expanded={open} onClick={toggle} className="text-left text-sm font-medium text-foreground mr-1">
                    <span className="note-title">{titleText}</span>
                  </button>
                  {titleTags.map((t) => (
                    <span key={t} className="px-2 py-0.5 rounded-full text-[11px] font-medium border bg-muted text-muted-foreground border-border">
                      {t}
                    </span>
                  ))}
                  {chips.map((k) => (
                    <button key={k} type="button" aria-pressed={picked === k} onClick={() => pickExam(k)} className={chip(picked === k)}>
                      {k}
                    </button>
                  ))}
                  <span className="ml-auto flex items-center gap-1">
                    {button}
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-label={open ? '접기' : '펼치기'}
                      onClick={toggle}
                      className="text-sm text-muted-foreground"
                    >
                      {open ? '▾' : '▸'}
                    </button>
                  </span>
                </div>
                {panel}
                {open && (
                  <div className="record-note px-3 pb-3 space-y-1 text-foreground">
                    {loading ? (
                      <p className="text-xs text-muted-foreground">불러오는 중…</p>
                    ) : !body ? (
                      <p className="text-xs text-muted-foreground">본문을 찾지 못했습니다</p>
                    ) : (
                      <ItemBody body={body} subs={subsForFilter(body, it, picked, kinds, years)} />
                    )}
                  </div>
                )}
              </div>
                )}
              </AnswerMemo>
            )
          })}
        </div>
      )}
      <AnswerPad
        pad={pad}
        padKey={padItem ? `record-note:${padItem.id}` : null}
        label={padItem ? `${splitTitleTag(padItem.title).text.trim() || '항목'} 그림판` : ''}
      />
    </div>
  )
}
