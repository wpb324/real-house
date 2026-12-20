import type { HouseTemplate } from '../types';

/**
 * 整套户型模板 = 一组房间模块的排布快照。
 * 它和用户自己拼出来的东西是同一种数据结构，所以模板不是特殊路径。
 * x/z 是模块中心在画布上的坐标，模块之间共边但不重叠。
 */
export const houseTemplates: HouseTemplate[] = [
  {
    id: 'one-bed',
    name: '一居室',
    tagline: '一个人住，进门先过道，客卧各一间',
    modules: [
      // 北侧私密区
      { sampleId: 'master-s', x: -0.4, z: -1.7, rotationY: 0 },
      { sampleId: 'living-s', x: 3.2, z: -1.8, rotationY: 0 },
      // 过道横在两组房间中间，四扇门都从这儿开
      { sampleId: 'hall-m', x: 2.4, z: 0.7, rotationY: 0 },
      // 南侧公共区
      { sampleId: 'kitchen-l', x: -1.6, z: 2.4, rotationY: 0 },
      { sampleId: 'entry-m', x: 1.1, z: 2.15, rotationY: 0 },
      { sampleId: 'bath-s', x: 3.4, z: 2.35, rotationY: 0 },
    ],
  },
  {
    id: 'two-bed',
    name: '两居室',
    tagline: '小两口，过道把卧室和客餐厅分开',
    modules: [
      { sampleId: 'master-m', x: -2.1, z: -1.9, rotationY: 0 },
      { sampleId: 'bedroom-s', x: 1.6, z: -1.5, rotationY: 0 },
      { sampleId: 'bath-s', x: 4.4, z: -0.95, rotationY: 0 },
      { sampleId: 'hall-m', x: 1.55, z: 0.7, rotationY: 0 },
      { sampleId: 'living-m', x: -2.3, z: 3.5, rotationY: 0 },
      { sampleId: 'dining-4', x: 1.6, z: 2.9, rotationY: 0 },
      { sampleId: 'kitchen-l', x: 4.8, z: 2.4, rotationY: 0 },
      { sampleId: 'entry-m', x: 1.1, z: 5.15, rotationY: 0 },
    ],
  },
  {
    id: 'three-bed',
    name: '三居室',
    tagline: '方正南北通透，主次儿童三卧居北，客餐厨阳居南',
    modules: [
      // 北侧私密区：主卧 + 次卧 + 儿童房并排，全部直通过道
      { sampleId: 'master-m', x: -2.7, z: -1.9, rotationY: 0 },
      { sampleId: 'bedroom-s', x: 1.0, z: -1.5, rotationY: 0 },
      { sampleId: 'kids-s', x: 4.1, z: -1.4, rotationY: 0 },
      // 中央横过道：串起南北动静两区
      { sampleId: 'hall-l', x: 1.2, z: 0.7, rotationY: 0 },
      // 南侧公共区 + 湿区：玄关入户 → 客餐厅连生活阳台，厨卫集中贴邻
      { sampleId: 'living-m', x: -2.5, z: 3.5, rotationY: 0 },
      { sampleId: 'balcony-l', x: -3.0, z: 6.4, rotationY: 0 },
      { sampleId: 'dining-4', x: 1.4, z: 2.9, rotationY: 0 },
      { sampleId: 'entry-m', x: 0.9, z: 5.15, rotationY: 0 },
      { sampleId: 'kitchen-l', x: 4.6, z: 2.4, rotationY: 0 },
      { sampleId: 'bath-s', x: 4.2, z: 4.35, rotationY: 0 },
    ],
  },
  {
    id: 'living-dining-master',
    name: '客餐卧 · 真实家具',
    tagline: '原木客厅、四人餐厅与主卧，两扇对门串起完整动线',
    modules: [
      { sampleId: 'living-m', x: 0, z: 0, rotationY: 0 },
      { sampleId: 'dining-showroom', x: 4.3, z: 0, rotationY: 0 },
      { sampleId: 'master-showroom', x: 4.8, z: -3.75, rotationY: 0 },
    ],
  },
  {
    id: 'empty',
    name: '空白画布',
    tagline: '从零开始自己拼',
    modules: [],
  },
  {
    id: 'living-showroom',
    name: '原木客厅 · 真实家具',
    tagline: '布艺沙发、木质家具与自然光，先从一间家开始',
    modules: [{ sampleId: 'living-m', x: 0, z: 0, rotationY: 0 }],
  },
];

export const getTemplate = (id: string) => houseTemplates.find((t) => t.id === id);
