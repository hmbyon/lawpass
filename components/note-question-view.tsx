'use client'

import { useMemo, useState } from 'react'
import type { Question, WrongNote } from '@/lib/types'
import { ChoiceMemoButton, ChoiceMemoPanel, useChoiceMemos } from '@/components/choice-memo'
import { renderHighlighted } from '@/lib/highlights'
import { HighlightEditor } from '@/components/highlight-editor'
import { PassageTable } from '@/components/passage-table'
import { QuestionImages } from '@/components/question-images'
import { DrawingPreview } from '@/components/drawing-preview'
import { canonicalSubLabel, deriveChoiceTruth, parseSubExplanations, resolveSubChoices, subItemDiffs } from '@/lib/subChoices'
import {
  ExplanationBox, choiceExplanationParts, subItemExplanationParts, hasExplanationParts, toExplanationBlocks,
  type ExplanationParts,
} from '@/components/quiz/explanation-blocks'
import { isAnswerLabel, isMultiAnswer, selectedLabels } from '@/lib/answers'

// 정규식으로 쪼갠 옛 보기별 해설(문자열). 키를 선학습과 똑같이(subexp_라벨) 써야 거기서 칠한 형광펜이 어긋나지 않는다
function legacySubParts(label: string, text: string): ExplanationParts {
  return { blocks: toExplanationBlocks(text), summaryKey: `subsum_${label}`, blockKey: () => `subexp_${label}` }
}

/**
 * 한 문제를 선학습과 같은 모양으로 보여 준다(읽기 + 형광펜·펜 자동표시).
 * 도면 이미지 → 발문·표 → ㄱㄴㄷ 보기와 그 보기의 해설 → ①~⑤ 선지와 그 선지의 해설 → 그림판에 그린 그림.
 * 오답노트 상세 창, 채점 직후 오답 분석 결과, D-1 암기장이 모두 이것을 쓴다 — 화면마다 따로 그리면 어긋난다
 * (예: ㄱㄴㄷㄹ 가 지문에 들어 있는 옛 문제는 선학습이 passage_stem·sub_ㄹ 칸에 칠하는데,
 * 다른 화면이 passage 칸만 보면 거기서 칠한 표시가 하나도 안 보인다)
 */
/** 내 답·헷갈림·분석이 없는 '열람 전용' 노트. 표시·선지 메모는 문제 id 로 따로 저장돼 선학습과 공유된다 */
export function asReadOnlyNote(q: Question): WrongNote {
  return {
    id: `browse_${q.id}`, questionId: q.id, question: q, userAnswer: '', status: null, isStudyMode: false, analysis: null,
    analysisHistory: [], dominantCause: null, createdAt: q.addedAt, wrongCount: 0, totalCount: 0, isBookmarked: false,
  }
}

// 지금 보고 있는 판례를 인용한 선지·보기에 붙일 강조 (판례 탭에서 넘긴다)
const CITED_RING = 'outline outline-2 -outline-offset-1 outline-primary/70'

export function NoteQuestionView({
  note,
  onChanged,
  summaryOnly = false,
  citedLabels,
}: {
  note: WrongNote
  onChanged?: () => void
  summaryOnly?: boolean
  citedLabels?: string[]
}) {
  const q = note.question
  // 선학습과 같은 판정: subItems 가 있으면 그것, 없으면 지문에서 ㄱㄴㄷ/가나다 줄을 파싱한다
  const subChoices = resolveSubChoices(q)
  // ①~⑤ 가 보기의 조합인 문제(구조화 보기가 있는 경우). 파싱으로만 찾은 경우는 O/X·선지 해설 규칙을 바꾸지 않는다
  const isCombination = (q.subItems?.length ?? 0) > 0
  // 선지 문장 자체의 참/거짓(O/X). 선학습과 같은 계산이라 옛 데이터에도 똑같이 뜬다
  const choiceTruth = subChoices ? q.choiceIsCorrectStatement : (deriveChoiceTruth(q) ?? q.choiceIsCorrectStatement)
  const subItemByLabel = useMemo(() => new Map((q.subItems ?? []).map((it) => [it.label, it])), [q.subItems])
  const legacySub = useMemo(
    () => (subChoices ? { ...parseSubExplanations(q.explanation), ...(q.subChoiceExplanations ?? {}) } : {}),
    [subChoices, q.explanation, q.subChoiceExplanations]
  )
  // 보기별 해설: 구조화된 것을 우선, 없으면 옛 문자열
  function subParts(label: string): ExplanationParts | null {
    const sub = subItemByLabel.get(label)
    const own = sub ? subItemExplanationParts(sub) : null
    if (own && hasExplanationParts(own)) return own
    const legacy = (legacySub as Record<string, string>)[label]
    return legacy?.trim() ? legacySubParts(label, legacy) : null
  }
  const hasPerItemExplanation =
    (subChoices?.items.some((item) => subParts(item.label) !== null) ?? false) ||
    (!isCombination && q.choices.some((c) => hasExplanationParts(choiceExplanationParts(q, c.label))))
  // 선지 메모는 오답노트와 따로 저장된다(선학습과 같은 저장소). 옛 메모(note.choiceMemos)도 이 안에 합쳐져 온다.
  // 여기서도 쓰고 고칠 수 있다
  const memo = useChoiceMemos(note.questionId)
  const mine = selectedLabels(note.userAnswer)
  // 내가 고른 조합과 정답 조합이 갈린 보기(ㄱㄷㄹ 을 골랐는데 정답이 ㄱㄹ 이면 ㄷ)
  const diffs = useMemo(() => subItemDiffs(q, note.userAnswer), [q, note.userAnswer])

  return (
    <div className="space-y-4">
      {/* 문제에 붙은 도면 이미지. 없으면 아무것도 그리지 않는다 */}
      <QuestionImages questionId={q.id} imageIds={q.images} poolId={q.poolId} readOnly />

      {/* 지문과 선지에 형광펜·펜 자동표시를 쓴다. 표시는 문제 id 로 저장돼 선학습과 같이 쓰인다 */}
      <HighlightEditor questionId={q.id} onChanged={onChanged} className="space-y-4">
        {({ highlights, remove: removeHighlight, fieldRef }) => (
          <>
            {/* 문제 지문 */}
            <div className="bg-muted/40 border border-border/60 rounded-lg p-3">
              <p className="text-xs text-muted-foreground mb-1">문제 지문</p>
              <p
                ref={fieldRef(subChoices ? 'passage_stem' : 'passage')}
                className="text-foreground leading-relaxed text-xs whitespace-pre-wrap select-text"
              >
                {renderHighlighted(
                  subChoices ? subChoices.stem : q.passage,
                  subChoices ? 'passage_stem' : 'passage',
                  highlights,
                  removeHighlight
                )}
              </p>

              {/* 지문 안의 표/서식 */}
              {q.passageTable && q.passageTable.length > 0 && (
                <div className="mt-2">
                  <PassageTable
                    tables={q.passageTable}
                    highlights={highlights}
                    onRemoveHighlight={removeHighlight}
                    registerRef={(key, el) => fieldRef(key)(el)}
                  />
                </div>
              )}

              {/* ㄱㄴㄷ 보기 — 각 보기 바로 밑에 그 보기의 해설 */}
              {subChoices && (
                <div className="mt-2 space-y-2 pl-3 border-l-2 border-border">
                  {subChoices.items.map((item) => {
                    const subItem = subItemByLabel.get(item.label)
                    const ox = subItem ? subItem.isCorrect : q.subChoiceAnswers?.[item.label]
                    const parts = subParts(item.label)
                    // ㄱㄴㄷㄹ 보기가 있는 문제에서 헷갈렸다고 고른 것은 선지 번호가 아니라 이 보기다
                    const confused = note.confusedWith?.includes(item.label) ?? false
                    const diff = diffs.get(canonicalSubLabel(item.label))
                    const cited = citedLabels?.includes(item.label) ?? false
                    return (
                      <div key={item.label}>
                        <div className={`flex gap-2 items-start text-xs ${cited ? `rounded-md ${CITED_RING} ` : ''}${
                            diff
                              ? 'rounded-md bg-red-100 px-1.5 py-1 ring-1 ring-red-400/60 dark:bg-red-900/20'
                              : confused
                                  ? 'rounded-md bg-amber-100 px-1.5 py-1 ring-1 ring-amber-400/60 dark:bg-amber-900/20'
                                  : ''
                          }`}
                        >
                          {ox !== undefined && (
                            <span className={`shrink-0 font-bold ${ox ? 'text-blue-400' : 'text-red-400'}`}>{ox ? 'O' : 'X'}</span>
                          )}
                          <span className="font-semibold text-primary shrink-0">{item.label}.</span>
                          {/* 보기 본문과 표시 라벨을 한 칸에 세로로 쌓는다. 라벨을 같은 줄에 두면 본문이 좁은 열로 눌려 깨진다.
                              본문 span 은 글자만 담아야 형광펜 위치(글자 오프셋)가 어긋나지 않는다 */}
                          <div className="flex-1 min-w-0">
                            <span ref={fieldRef(`sub_${item.label}`)} className="block text-foreground leading-relaxed select-text">
                              {renderHighlighted(item.text, `sub_${item.label}`, highlights, removeHighlight)}
                            </span>
                            {(diff || confused) && (
                              <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px]">
                                {diff && (
                                  <span
                                    className="font-medium text-red-600 dark:text-red-400"
                                    title={diff === 'wrongPick' ? '내가 고른 조합엔 있는데 정답 조합엔 없는 보기' : '정답 조합엔 있는데 내가 고르지 않은 보기'}
                                  >
                                    ✗ 여기서 갈림
                                  </span>
                                )}
                                {confused && (
                                  <span className="text-amber-600 dark:text-amber-400">
                                    {note.status === '찍음' ? '🎲 찍음' : '🤔 헷갈림'}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          <ChoiceMemoButton label={item.label} m={memo} />
                        </div>
                        {/* 이 보기에 남긴 메모(선학습과 같은 저장소, 보기 라벨로 저장된다) */}
                        <ChoiceMemoPanel label={item.label} m={memo} className="ml-3 mt-1" />
                        {parts && (
                          <ExplanationBox
                            parts={parts}
                            highlights={highlights}
                            onRemove={removeHighlight}
                            fieldRef={fieldRef}
                            className="ml-3 mt-1"
                            summaryOnly={summaryOnly}
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
              {subChoices?.tail && (
                <span ref={fieldRef('sub_tail')} className="mt-2 block text-xs leading-relaxed text-foreground whitespace-pre-wrap select-text">
                  {renderHighlighted(subChoices.tail, 'sub_tail', highlights, removeHighlight)}
                </span>
              )}
            </div>

            {/* 선지 */}
            <div className="space-y-1">
              {q.choices.map((c) => (
                <div key={c.label}>
                  <div
                    className={`flex gap-2 p-2 rounded-lg text-xs border ${
                      isAnswerLabel(q.answer, c.label)
                        ? 'border-emerald-500 bg-emerald-100 text-emerald-900 dark:border-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-300'
                        : mine.includes(c.label)
                          ? 'border-red-500 bg-red-100 text-red-900 dark:border-red-600 dark:bg-red-900/20 dark:text-red-300'
                          : 'border-border text-muted-foreground'
                    } ${citedLabels?.includes(c.label) ? CITED_RING : ''} ${
                      // 헷갈린 선지는 ㄱㄴㄷ 보기와 같은 노란 박스로 감싼다. 정답·내 답 색 위에는 노란 테두리만 더한다
                      note.confusedWith?.includes(c.label)
                        ? isAnswerLabel(q.answer, c.label) || mine.includes(c.label)
                          ? 'ring-2 ring-amber-400/70'
                          : 'bg-amber-100 ring-1 ring-amber-400/60 dark:bg-amber-900/20'
                        : ''
                    }`}
                  >
                    <span className="font-semibold shrink-0">{c.label}</span>
                    {/* 선지 문장 자체의 참/거짓 (정답 여부와 별개). 조합형(ㄱㄴㄷ 보기) 문제의 ①~⑤ 에는 선학습처럼 붙이지 않는다 */}
                    {!isCombination && choiceTruth?.[c.label] !== undefined && (
                      <span className={`shrink-0 font-bold ${choiceTruth[c.label] ? 'text-blue-400' : 'text-red-400'}`}>
                        {choiceTruth[c.label] ? 'O' : 'X'}
                      </span>
                    )}
                    <span ref={fieldRef(`choice_${c.label}`)} className="flex-1 select-text">
                      {renderHighlighted(c.text, `choice_${c.label}`, highlights, removeHighlight)}
                    </span>
                    {/* 표시는 오른쪽에 세로로 쌓는다(정답 → 헷갈림 → 내 답). 가로로 늘어놓으면 표시가 폭을 차지해
                        선지 글이 왼쪽으로 몰리고 여백만 늘었다 */}
                    <div className="ml-auto flex shrink-0 flex-col items-end gap-0.5">
                      {citedLabels?.includes(c.label) && <span className="font-semibold text-primary">📌 이 판례</span>}
                      {isAnswerLabel(q.answer, c.label) && (
                        <span>✓ 정답{isMultiAnswer(q.answer) && !mine.includes(c.label) ? ' · 놓침' : ''}</span>
                      )}
                      {note.confusedWith?.includes(c.label) && (
                        <span className="text-amber-600 dark:text-amber-400">
                          {note.status === '찍음' ? '🎲 찍음' : '🤔 헷갈림'}
                        </span>
                      )}
                      {mine.includes(c.label) && !isAnswerLabel(q.answer, c.label) && <span>✗ 내 답</span>}
                    </div>
                    {/* 조합형 문제의 ①~⑤ 는 선학습처럼 메모 버튼을 숨기되, 이미 쓴 메모가 있으면 고칠 수 있게 남긴다 */}
                    {(!isCombination || memo.memos[c.label]) && <ChoiceMemoButton label={c.label} m={memo} />}
                  </div>
                  <ChoiceMemoPanel label={c.label} m={memo} className="ml-2 mt-0.5" />
                  {/* 선학습과 같은 자리·같은 필드 키라, 거기서 해설에 칠한 형광펜·펜 표시가 그대로 보인다.
                      조합형(ㄱㄴㄷ) 문제의 ①~⑤는 조합 결과일 뿐이라 선학습처럼 선지 해설을 붙이지 않는다 */}
                  {!isCombination && (
                    <ExplanationBox
                      parts={choiceExplanationParts(q, c.label)}
                      highlights={highlights}
                      onRemove={removeHighlight}
                      fieldRef={fieldRef}
                      summaryOnly={summaryOnly}
                    />
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </HighlightEditor>

      {/* 해설. 선지별·보기별 해설이 하나라도 있으면 위에서 각 자리에 보여 줬으므로 합쳐 둔 해설은 겹쳐서 숨긴다 */}
      {!summaryOnly && q.explanation && !hasPerItemExplanation && (
        <div className="bg-muted/40 border border-border/60 rounded-lg p-3">
          <p className="text-xs text-muted-foreground mb-1 font-medium">해설</p>
          <p className="text-foreground text-xs leading-relaxed whitespace-pre-wrap break-words">{q.explanation}</p>
        </div>
      )}

      {/* 선학습 그림판에 그린 그림 (읽기 전용) */}
      <DrawingPreview questionId={q.id} />
    </div>
  )
}
