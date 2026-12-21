'use client'

import { FilterChips } from '@/components/filter-chips'
import { KIND_CHIPS } from '@/lib/caseStudy/group'

// 필터 카드 — 사례형 CBT 실전(case-cbt)과 같은 클래스
export const SECTION = 'bg-card border border-border rounded-xl p-4 space-y-3'
export const LABEL = 'text-xs font-medium text-muted-foreground'
export const smallBtn = (on: boolean) =>
  `text-[10px] px-2 py-0.5 rounded-full border transition-colors ${on ? 'border-primary text-primary' : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/40'}`

interface Props {
  kinds: string[]
  setKinds: (v: string[]) => void
  years: string[]
  setYears: (v: string[]) => void
  yearOptions: string[] // 최신순
}

// 시험 유형(변호사시험·모의고사) + 연도(최근 N개년) 카드. 사례형 답안·목차(진도별·회차별)와 기록형 정리본이 같이 쓴다
export function ExamFilterCards({ kinds, setKinds, years, setYears, yearOptions }: Props) {
  const allYearsSelected = yearOptions.length > 0 && yearOptions.every((y) => years.includes(y))
  return (
    <>
      <div className="bg-card border border-border rounded-xl p-4 space-y-2">
        <label className={LABEL}>시험 유형 (복수 선택)</label>
        <FilterChips options={KIND_CHIPS} selected={kinds} onChange={setKinds} />
      </div>
      {yearOptions.length > 0 && (
        <div className={SECTION}>
          <div className="flex items-center justify-between gap-2">
            <label className={LABEL}>연도 (복수 선택)</label>
            {/* 최근 N개년 — 사례형 CBT 실전과 같은 방식: 목록에 있는 연도 중 최근 N개 */}
            <div className="flex flex-wrap justify-end gap-1.5">
              {[1, 3, 5].map((n) => (
                <button key={n} onClick={() => setYears(yearOptions.slice(0, n))} className={smallBtn(false)}>
                  최근 {n}개년
                </button>
              ))}
              <button onClick={() => setYears(allYearsSelected ? [] : yearOptions)} className={smallBtn(allYearsSelected)}>
                전체
              </button>
            </div>
          </div>
          <FilterChips options={yearOptions} selected={years} onChange={setYears} />
        </div>
      )}
    </>
  )
}
