'use strict';
'require view';
'require fs';
'require ui';

function panel(title, path, detail) {
  const output = E('pre', { 'style': 'white-space:pre-wrap;overflow-wrap:anywhere;max-height:28em;overflow:auto' }, _('Not queried'));
  const button = E('button', { 'class':'btn cbi-button cbi-button-action', 'type':'button' }, _('Read now'));
  button.addEventListener('click', function() {
    button.disabled = true;
    output.textContent = _('Reading...');
    fs.exec(path, []).then(function(result) {
      output.textContent = (result.stdout || '') + (result.stderr ? '\n' + result.stderr : '') +
        (result.code ? '\nExit: ' + result.code : '');
    }).catch(function(err) {
      output.textContent = _('Query unavailable: ') + String(err);
    }).finally(function() { button.disabled = false; });
  });
  return E('div', {'class':'cbi-section'}, [E('h3',{},title), E('p',{},detail), button, output]);
}

return view.extend({
  render: function() {
    return E('div', {}, [
      E('h2', {}, _('TL-MR6400 V7 · Health & LTE')),
      E('p', {}, [E('a',{href:L.url('admin','status','mrsetup')},'Setup'), ' · ',
        E('a',{href:L.url('admin','status','mrdns')},'DNS'), ' · ',
        E('a',{href:L.url('admin','status','mrddns')},'DDNS / No-IP')]),
      E('p', {}, _('On-demand only. No polling, radio writes, service restart or flash operations.')),
      panel(_('Memory and system'), '/usr/sbin/mr6400-health',
        _('Available memory, slab, overlay capacity and recent OOM indicators. A single sample does not establish a leak.')),
      panel(_('QMI modem and LTE aggregation'), '/usr/sbin/mr6400-modem',
        _('Read capabilities, signal and serving system. CA and cell information may be unsupported. No band locks.')),
      E('p', {}, _('Configure the QMI APN and network modes in Network → Interfaces. Use mr6400-memwatch via SSH for bounded memory samples.'))
    ]);
  },
  handleSaveApply: null, handleSave: null, handleReset: null
});
