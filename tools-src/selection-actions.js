export const selectionSettingsChanged = 'awm-selection-settings-changed';
export const selectionActionSelector = 'button,[role="button"],[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],input[type="button"],input[type="submit"]';

const controllers = new WeakMap();
const normalize = value => String(value ?? '').trim().replace(/\s+/g,' ');
const docs = '[data-awm-selection-settings]';
const getController = doc => {
 let controller = controllers.get(doc);
 if (!controller) {
  controller = { actions: [], signature: '', settings: null, save: null };
  controllers.set(doc, controller);
 }
 return controller;
};

function labelFor(action) {
 const references = normalize(action.getAttribute('aria-labelledby')).split(' ').filter(Boolean);
 const referenced = normalize(references.map(id => action.ownerDocument.getElementById(id)?.textContent).join(' '));
 const text = action.cloneNode(true);
 text.querySelectorAll('[aria-hidden="true"],[hidden],svg,style').forEach(node => node.remove());
 return referenced || normalize(action.getAttribute('aria-label')) || normalize(text.textContent)
  || normalize(action.value) || normalize(action.getAttribute('title'));
}

function commandFor(action) {
 const commandAttributes = ['data-selection-action','data-action','data-act','data-command','data-key'];
 const command = commandAttributes.map(name => action.getAttribute(name)).find(Boolean)
  || [...action.attributes].find(attr => /^data-.+-action$/.test(attr.name) && attr.value)?.value;
 return normalize(command || action.id || action.getAttribute('name'));
}

export function selectionProviderKey(root) {
 const explicit = root.getAttribute('data-selection-provider') || root.id;
 if (explicit) return explicit;
 const parts = [];
 for (let node = root; node && node !== root.ownerDocument.body && parts.length < 4; node = node.parentElement) {
  if (node.id) {
   parts.unshift('#' + node.id);
   break;
  }
  const className = [...node.classList].find(name => !/^(show|shown|hide|hidden|active|open|visible|arrow-.+)$/i.test(name));
  const siblings = [...(node.parentElement?.children || [])].filter(other => other.tagName === node.tagName && (!className || other.classList.contains(className)));
  parts.unshift(node.localName + (className ? '.' + className : '') + ':' + (siblings.indexOf(node) + 1));
 }
 return parts.join('/');
}

export function offeredSelectionAction(action, root) {
 for (let node = action; node && node !== root; node = node.parentElement) {
  if (node.hidden || node.style?.display === 'none' || node.getAttribute('aria-hidden') === 'true') return false;
  // Our own rule sets display:none. The original inline, hidden and aria states
  // above are still the provider's states, even when our setting is off.
  if (!node.hasAttribute('data-awm-selection-hidden') && node.ownerDocument.defaultView.getComputedStyle(node).display === 'none') return false;
 }
 return true;
}

export function readSelectionActions(root, provider, available = () => true) {
 const found = [];
 const occurrences = new Map();
 const actions = root.matches(selectionActionSelector) ? [root] : root.querySelectorAll(selectionActionSelector);
 for (const node of actions) {
  const command = commandFor(node);
  const label = labelFor(node) || command;
  if (!label) continue;
  const identity = command || label;
  const occurrence = (occurrences.get(identity) || 0) + 1;
  occurrences.set(identity, occurrence);
  if (!available(node, root)) continue;
  found.push({ key: JSON.stringify([provider, identity, occurrence]), provider, command, label, node });
 }
 return found;
}

export function showSelectionAction(action, settings) {
 const saved = settings.selectionToolbarActions;
 if (typeof saved?.[action.key] === 'boolean') return saved[action.key];
 // The former setting was shared by same-command actions. Apply a saved
 // value to those actual commands until each gets an independent preference.
 if (action.command && Object.hasOwn(saved ?? {}, action.command) && typeof saved[action.command] === 'boolean') return saved[action.command];
 return true;
}

function rowFor(doc, key) {
 const label = doc.createElement('label');
 label.className = 'awm-extension-toggle checkbox_label';
 const input = doc.createElement('input');
 input.type = 'checkbox';
 input.dataset.awmSelectionAction = key;
 const track = doc.createElement('span');
 track.className = 'awm-switch-track';
 track.setAttribute('aria-hidden', 'true');
 const caption = doc.createElement('span');
 caption.className = 'awm-switch-caption';
 label.append(input, track, caption);
 return label;
}

function render(doc, controller) {
 const {actions, settings} = controller;
 if (!settings) return;
 const counts = new Map();
 for (const {label} of actions) counts.set(label, (counts.get(label) || 0) + 1);
 for (const slot of doc.querySelectorAll('[data-awm-extra-tools-slot]')) {
  let section = slot.querySelector(docs);
  if (!section) {
   section = doc.createElement('section');
   section.className = 'awm-extension-card';
   section.dataset.awmSelectionSettings = '';
   const title = doc.createElement('h3');
   title.textContent = '选文工具栏';
   const content = doc.createElement('div');
   content.dataset.awmSelectionActions = '';
   const empty = doc.createElement('p');
   empty.dataset.awmSelectionEmpty = '';
   empty.textContent = '在聊天正文选中文字后，这里会显示已捕获的操作。';
   section.append(title, content, empty);
   slot.append(section);
  }
  const content = section.querySelector('[data-awm-selection-actions]');
  const rows = new Map([...content.children].map(row => [row.firstElementChild.dataset.awmSelectionAction, row]));
  let next = content.firstElementChild;
  for (const action of actions) {
   const row = rows.get(action.key) || rowFor(doc, action.key);
   rows.delete(action.key);
   const input = row.firstElementChild;
   const caption = row.lastElementChild;
   input.checked = showSelectionAction(action, settings);
   if (caption.textContent !== action.label) caption.textContent = action.label;
   if (counts.get(action.label) > 1) {
    const source = action.node.closest('[data-selection-toolbar],[role="toolbar"],[role="group"]')?.getAttribute('aria-label')
     || action.provider;
    row.title = source;
    input.setAttribute('aria-description', source);
   } else {
    row.removeAttribute('title');
    input.removeAttribute('aria-description');
   }
   input.onchange = () => {
    const previous = settings.selectionToolbarActions;
    settings.selectionToolbarActions = {...previous, [action.key]: input.checked};
    try {
     controller.save();
    } catch (error) {
     settings.selectionToolbarActions = previous;
     console.error('[鱼板面] 选文操作开关保存失败', {provider:action.provider, action:action.command, error});
     doc.defaultView.toastr?.error?.('选文工具栏设置未保存');
     render(doc, controller);
     return;
    }
    console.info('[鱼板面] 选文操作显示设置', {provider:action.provider, action:action.command, visible:input.checked});
    render(doc, controller);
    doc.dispatchEvent(new doc.defaultView.Event(selectionSettingsChanged));
   };
   if (row !== next) content.insertBefore(row, next);
   next = row.nextElementSibling;
  }
  for (const row of rows.values()) row.remove();
  section.querySelector('[data-awm-selection-empty]').hidden = actions.length > 0;
 }
}

export function setCapturedSelectionActions(doc, actions) {
 const controller = getController(doc);
 const signature = JSON.stringify(actions.map(({key,label}) => [key,label]));
 controller.actions = actions;
 if (signature === controller.signature) return;
 controller.signature = signature;
 console.debug('[鱼板面] 选文操作捕获更新', {providers:new Set(actions.map(action => action.provider)).size, actions:actions.length});
 render(doc, controller);
}

export function bindSelectionSettings(settings, save, doc=document) {
 const controller = getController(doc);
 controller.settings = settings;
 controller.save = save;
 render(doc, controller);
}
