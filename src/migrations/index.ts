import * as migration_20261225_191243_initial from './20261225_191243_initial';
import * as migration_20261229_212158_photo_storage from './20261229_212158_photo_storage';

export const migrations = [
  {
    up: migration_20261225_191243_initial.up,
    down: migration_20261225_191243_initial.down,
    name: '20261225_191243_initial',
  },
  {
    up: migration_20261229_212158_photo_storage.up,
    down: migration_20261229_212158_photo_storage.down,
    name: '20261229_212158_photo_storage'
  },
];
