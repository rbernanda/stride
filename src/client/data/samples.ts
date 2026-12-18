import { LAP_MODE, type Lap, type Run } from '../../shared/workout.js'

export const SAMPLE_RUNS: Run[] = [
  {
    name: 'Hill repeats',
    date: 'Sample session',
    laps: [
      [1, 400, 134, 165, 140, LAP_MODE.warmUp],
      ...[0, 1, 2, 3, 4].flatMap((i): Lap[] => [
        [0.6, 180 - i * 4, 155 + i * 4, 173 + i * 3, 210 + i * 7, LAP_MODE.work],
        [0.14, 75, 142 + i * 3, 125, 96, LAP_MODE.recovery],
      ]),
      [1, 440, 139, 160, 131, LAP_MODE.coolDown],
    ],
  },
  {
    name: 'Tempo run',
    date: 'Sample session',
    laps: [
      [1, 410, 121, 169, 120, LAP_MODE.warmUp],
      [2, 620, 160, 178, 181, LAP_MODE.work],
      [2, 592, 171, 185, 205, LAP_MODE.work],
      [1, 480, 144, 152, 127, LAP_MODE.coolDown],
    ],
  },
]
