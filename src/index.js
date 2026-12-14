'use strict';

const { App, compose } = require('./app');
const { HttpError } = require('./context');
const { Router } = require('./router');
const middleware = require('./middleware');

function velo(options) {
  return new App(options);
}

module.exports = Object.assign(velo, { App, HttpError, Router, compose, ...middleware });
