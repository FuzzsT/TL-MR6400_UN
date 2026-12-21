'use strict';
'require view';
'require mrpanel';

return view.extend({
  render: function() { return mrpanel.render('Setup'); },
  handleSaveApply: null, handleSave: null, handleReset: null
});
