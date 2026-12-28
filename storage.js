'use strict';
const os = require('node:os');
const path = require('node:path');

// The Mac distribution can be replaced without replacing its drawings or approvals.
const defaultData = process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support', 'DuoPaint')
    : path.join(__dirname, 'data');
module.exports = path.resolve(process.env.PAINT_DATA || defaultData);
