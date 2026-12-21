'use strict';
'require view';
'require mrpanel';

return view.extend({
  render: function() { return mrpanel.render('DNS'); },
  handleSaveApply: null, handleSave: null, handleReset: null
});
