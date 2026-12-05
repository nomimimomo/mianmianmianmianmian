const actions = [
 {key:'edit', label:'铅笔', enabled:true, selector:'#awmInlineSelection button'},
 {key:'excerpt', label:'书摘', enabled:true, selector:'#be-float-bar [data-act="excerpt"]'},
 {key:'beautify', label:'美化', enabled:true, selector:'[data-repo-action="beautify"],[data-snip-action="beautify"]'},
 {key:'collect', label:'收藏', selector:'[data-repo-action="collect"],[data-snip-action="collect"]'},
 {key:'merge', label:'合并', selector:'[data-repo-action="merge"],[data-snip-action="merge"],[data-repo-action="clear-merge"]'},
 {key:'highlight', label:'划线', selector:'#be-float-bar [data-act="highlight"]'},
 {key:'thought', label:'想法', selector:'#be-float-bar [data-act="thought"]'},
 {key:'pick', label:'设为开头／结尾', selector:'#be-float-bar [data-act="pick"]'},
 {key:'other', label:'其他插件自定义操作'},
];

export const selectionSettingsChanged = 'awm-selection-settings-changed';

function actionEnabled(settings, action) {
 const saved = settings.selectionToolbarActions?.[action.key];
 return typeof saved === 'boolean' ? saved : action.enabled === true;
}

export function showSelectionAction(button, settings) {
 const action = actions.find(item => item.selector && button.matches(item.selector)) ?? actions.at(-1);
 return actionEnabled(settings, action);
}

export function bindSelectionSettings(settings, save, doc=document) {
 const slots = doc.querySelectorAll('[data-awm-extra-tools-slot]');
 for (const slot of slots) {
  let section = slot.querySelector('[data-awm-selection-settings]');
  if (!section) {
   section = doc.createElement('section');
   section.className = 'awm-extension-card';
   section.dataset.awmSelectionSettings = '';
   const title = doc.createElement('h3');
   title.textContent = '选文工具栏';
   section.append(title);
   for (const action of actions) {
    const label = doc.createElement('label');
    label.className = 'awm-extension-toggle checkbox_label';
    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.dataset.awmSelectionAction = action.key;
    const track = doc.createElement('span');
    track.className = 'awm-switch-track';
    track.setAttribute('aria-hidden', 'true');
    const caption = doc.createElement('span');
    caption.className = 'awm-switch-caption';
    caption.textContent = action.label;
    label.append(input, track, caption);
    section.append(label);
    input.onchange = () => {
     settings.selectionToolbarActions = {...settings.selectionToolbarActions, [action.key]:input.checked};
     save();
     bindSelectionSettings(settings, save, doc);
     doc.dispatchEvent(new doc.defaultView.Event(selectionSettingsChanged));
     console.info('[鱼板面] 选文工具栏显示设置', {action:action.key, visible:input.checked});
    };
   }
   slot.append(section);
  }
  for (const input of section.querySelectorAll('[data-awm-selection-action]')) {
   const action = actions.find(item => item.key === input.dataset.awmSelectionAction);
   if (action) input.checked = actionEnabled(settings, action);
  }
 }
}
