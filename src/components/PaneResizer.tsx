import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';

type Props = {
  width: number;
  min: number;
  max: number;
  defaultWidth: number;
  onChange: (width: number) => void;
};

const STEP = 24;

/**
 * 지도와 결과 창 사이의 경계. 끌면 결과 창 너비가 바뀐다.
 * 결과 창이 화면 오른쪽 끝에 붙어 있으므로 너비 = 창 오른쪽 끝 − 포인터 x.
 * 키보드: ←/→로 24px씩, Home/End로 최소·최대, 두 번 누르기(더블클릭)나 Enter로 처음 너비.
 */
export default function PaneResizer({ width, min, max, defaultWidth, onChange }: Props) {
  const dragging = useRef(false);
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)));

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    document.body.classList.add('is-resizing');
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) onChange(clamp(document.documentElement.clientWidth - e.clientX));
  };
  // 끌기를 끝내는 길은 여러 가지다: 버튼을 뗄 때, 브라우저가 포인터를 빼앗을 때(lostpointercapture),
  // 경계가 화면에서 사라질 때(언마운트). 어느 쪽이든 is-resizing을 지워야 지도가 다시 눌린다
  const finish = () => {
    dragging.current = false;
    document.body.classList.remove('is-resizing');
  };
  const stop = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    finish();
  };
  useEffect(() => finish, []);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next =
      e.key === 'ArrowLeft'
        ? width + STEP
        : e.key === 'ArrowRight'
          ? width - STEP
          : e.key === 'Home'
            ? min
            : e.key === 'End'
              ? max
              : e.key === 'Enter'
                ? defaultWidth
                : null;
    if (next === null) return;
    e.preventDefault();
    onChange(clamp(next));
  };

  return (
    <div
      className="pane-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="결과 창 너비"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      tabIndex={0}
      title="끌어서 결과 창 너비 바꾸기 (두 번 누르면 처음 너비)"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={finish}
      onDoubleClick={() => onChange(defaultWidth)}
      onKeyDown={onKeyDown}
    />
  );
}
