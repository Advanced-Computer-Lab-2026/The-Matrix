import config from '../../shared/campusRooms.json' with { type: 'json' };

export const normalizeRoom = room => String(room || '').trim().toUpperCase()
  .replace(/^H\s+(\d+)$/, 'H$1').replace(/^([CD]\d)\s+(\d{3})$/, '$1.$2');

export const CAMPUS_ROOMS = Object.freeze(Object.fromEntries(['lecture','tutorial','lab'].map(type => [type,
  Object.freeze(config[type].halls || config[type].ranges.flatMap(({ building, lastRoom }) =>
    config.floors.flatMap(floor => Array.from({ length: lastRoom }, (_, index) => `${building}.${floor}${String(index + 1).padStart(2, '0')}`))))
])));

export const roomsForSession = type => CAMPUS_ROOMS[type] || [];
