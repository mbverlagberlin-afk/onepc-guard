'use strict';

(async () => {
    BRAND = await call('app:brand');
    document.title = BRAND.name;
    document.getElementById('brand-name').textContent = BRAND.name;
    document.getElementById('brand-claim').textContent = BRAND.claim;
    await loadLicense();
    go('overview');
    const settings = await call('settings:get');
    state.update = settings.update;
    renderUpdateBar();
})();
