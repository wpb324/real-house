import type { ReactNode } from 'react';
import type { RoomType } from '../types';

/**
 * 全站唯一图标系统：24 网格、stroke 1.5、圆头圆角、currentColor。
 * 新增图标只往 ICONS 里加路径，不要引第二套风格。
 */
export type IconName =
  | 'sofa'
  | 'dining'
  | 'kitchen'
  | 'hall'
  | 'entry'
  | 'balcony'
  | 'bedDouble'
  | 'bedSingle'
  | 'kids'
  | 'study'
  | 'bath'
  | 'template'
  | 'furniture'
  | 'table'
  | 'lamp'
  | 'box'
  | 'plant'
  | 'palette'
  | 'swatch'
  | 'sparkle'
  | 'cube'
  | 'walk'
  | 'fit'
  | 'undo'
  | 'redo'
  | 'share'
  | 'save'
  | 'camera'
  | 'trash'
  | 'chevronLeft'
  | 'chevronRight'
  | 'more'
  | 'close';

const P = (d: string[], key?: string) =>
  d.map((x) => <path key={key + x} d={x} />);

const ICONS: Record<IconName, ReactNode> = {
  // 房间类型
  sofa: P(
    ['M6 11V8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3', 'M4 11h16v5H4z', 'M4 11a2 2 0 0 0-2 2v3', 'M20 11a2 2 0 0 1 2 2v3', 'M7 16v2', 'M17 16v2'],
    'sofa',
  ),
  dining: P(['M8 4v5a2 2 0 0 0 4 0V4', 'M10 4v16', 'M17 4c1.5 2 1.5 4.5 0 6.5V20'], 'dining'),
  kitchen: P(
    ['M4 11h16', 'M6 11v4a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3v-4', 'M9 8c0-1.2 1-1.3 1-2.5', 'M14 8c0-1.2 1-1.3 1-2.5'],
    'kitchen',
  ),
  hall: P(['M3 6h5', 'M12 6h9', 'M3 18h4', 'M11 18h10', 'M12 9v7', 'M9.5 13.5L12 16l2.5-2.5'], 'hall'),
  entry: P(['M7 3h10a1 1 0 0 1 1 1v16H6V4a1 1 0 0 1 1-1z', 'M15 11.5v1.5', 'M6 20h12'], 'entry'),
  balcony: P(['M3 20h18', 'M6 20v-6', 'M18 20v-6', 'M3 14h18', 'M12 4a3 3 0 0 1 3 3H9a3 3 0 0 1 3-3z'], 'balcony'),
  bedDouble: P(
    ['M3 17v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4', 'M2 17h20', 'M6 11V8h5v3', 'M13 11V8h5v3', 'M4 17v2', 'M20 17v2'],
    'bed',
  ),
  bedSingle: P(['M3 17v-4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4', 'M2 17h19', 'M6 11V8h4v3', 'M4 17v2', 'M19 17v2'], 'bed1'),
  kids: P(['M5 8v12', 'M19 8v12', 'M5 12h14', 'M5 20h14', 'M9 12v8', 'M15 12v8', 'M5 8h14'], 'kids'),
  study: P(['M12 7c-1.8-1.4-4.6-1.6-7-1v12c2.4-.6 5.2-.4 7 1', 'M12 7c1.8-1.4 4.6-1.6 7-1v12c-2.4-.6-5.2-.4-7 1', 'M12 7v12'], 'study'),
  bath: P(['M12 4c3 4 5 6.4 5 9a5 5 0 0 1-10 0c0-2.6 2-5 5-9z'], 'bath'),

  // 面板 / 操作
  template: P(['M4 4h7v7H4z', 'M13 4h7v4h-7z', 'M13 11h7v9h-7z', 'M4 14h7v6H4z'], 'template'),
  furniture: P(['M12 8v8', 'M8 12h8', 'M4.5 4.5h15a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1z'], 'furniture'),
  table: P(['M3 10h18', 'M5 10l1 9', 'M19 10l-1 9', 'M8 6h8v4H8z'], 'table'),
  lamp: P(['M9 3h6l3 7H6z', 'M12 10v8', 'M8 21h8'], 'lamp'),
  box: P(['M4 8l8-4 8 4v8l-8 4-8-4z', 'M4 8l8 4 8-4', 'M12 12v8'], 'box'),
  plant: P(['M12 21v-7', 'M12 14c0-3 2-5 5-5 0 3-2 5-5 5z', 'M12 15c0-3-2-5-5-5 0 3 2 5 5 5z', 'M8 21h8'], 'plant'),
  palette: P(
    ['M9 8.5a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z', 'M15.5 8.5a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z', 'M12.25 14a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z'],
    'palette',
  ),
  swatch: P(['M13 3h7a1 1 0 0 1 1 1v7h-8z', 'M4 13h8v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z', 'M12 12l4 4'], 'swatch'),
  sparkle: P(['M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6z', 'M17.5 14l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z'], 'sparkle'),
  cube: P(['M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M12 12l8-4.5', 'M12 12v9', 'M12 12L4 7.5'], 'cube'),
  walk: P(['M8 21V9a4 4 0 0 1 8 0v12', 'M12 12.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z', 'M6 21h12'], 'walk'),
  fit: P(['M4 9V5.5a1.5 1.5 0 0 1 1.5-1.5H9', 'M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9', 'M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15', 'M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15'], 'fit'),
  undo: P(['M4 9h10a5 5 0 0 1 0 10h-4', 'M8 5L4 9l4 4'], 'undo'),
  redo: P(['M20 9H10a5 5 0 0 0 0 10h4', 'M16 5l4 4-4 4'], 'redo'),
  share: P(['M10 14a4 4 0 0 1 0-5.7l2-2a4 4 0 0 1 5.7 5.7l-1 1', 'M14 10a4 4 0 0 1 0 5.7l-2 2A4 4 0 0 1 6.3 12l1-1'], 'share'),
  save: P(
    ['M6 3h9a2 2 0 0 1 1.4.6l3 3A2 2 0 0 1 20 8v12a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M8 3v5h8V3', 'M7 21v-7h10v7'],
    'save',
  ),
  camera: P(
    ['M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z', 'M12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'],
    'camera',
  ),
  trash: P(['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v6', 'M14 11v6'], 'trash'),
  chevronLeft: P(['M15 5l-7 7 7 7'], 'cl'),
  chevronRight: P(['M9 5l7 7-7 7'], 'cr'),
  more: P(['M5 12h.01', 'M12 12h.01', 'M19 12h.01'], 'more'),
  close: P(['M6 6l12 12', 'M18 6L6 18'], 'close'),
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className ?? 'h-[18px] w-[18px] shrink-0'}
    >
      {ICONS[name]}
    </svg>
  );
}

/** 房间类型 → 图标；新增 RoomType 时这里会编译不过，避免漏配 */
export const roomTypeIcon: Record<RoomType, IconName> = {
  living: 'sofa',
  dining: 'dining',
  kitchen: 'kitchen',
  hall: 'hall',
  entry: 'entry',
  balcony: 'balcony',
  master: 'bedDouble',
  bedroom: 'bedSingle',
  kids: 'kids',
  study: 'study',
  bath: 'bath',
};
