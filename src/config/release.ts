/**
 * The one place that says which version of the product this is. Banners, footers and notices read it from here, so
 * the app can never again call itself «6.0» in one corner, «8.0» in another and «10.0» in a third.
 * tests/catalogue/honesty.test.ts keeps package.json and this file in step.
 */
export const APP_VERSION = '1.1';
export const APP_RELEASE_LABEL = `Версия ${APP_VERSION} · ноябрь 2026`;
