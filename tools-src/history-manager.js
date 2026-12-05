import {callGenericPopup,POPUP_TYPE} from '/scripts/popup.js';
import {deleteSelectedMessages,liveChat} from './chat-delete.js';
import { chat, getCurrentChatId, eventSource, event_types } from '/script.js';
import { jumpToFloor,triggerSlash } from './chat-tools.js';
const helperCall=(name,...args)=>{const fn=globalThis.TavernHelper?.[name]||globalThis[name];if(typeof fn!=='function')throw Error('此操作需要启用酒馆助手：'+name);return fn.apply(globalThis.TavernHelper||globalThis,args);};
const getLastMessageId=()=>liveChat().length-1;
const getChatMessages=()=>liveChat().map((m,i)=>({message_id:i,role:m.is_system?'system':m.is_user?'user':'assistant',name:m.name,message:m.mes,is_hidden:!!m.is_system}));
const deleteChatMessages=(...args)=>helperCall('deleteChatMessages',...args);
const createChatMessages=(...args)=>helperCall('createChatMessages',...args);
const rotateChatMessages=(...args)=>helperCall('rotateChatMessages',...args);
let refreshOpenHistory=null,refreshQueued=false;
eventSource.on(event_types.CHAT_CHANGED,()=>{refreshOpenHistory=null;document.querySelectorAll('[id^="awm_chat_history_"]').forEach(el=>el.remove());});
function queueHistoryRefresh(){
 if(refreshQueued||!refreshOpenHistory||!$('#awm_chat_history_manager_modal').is(':visible'))return;
 refreshQueued=true;requestAnimationFrame(()=>{refreshQueued=false;if(refreshOpenHistory&&$('#awm_chat_history_manager_modal').is(':visible'))refreshOpenHistory();});
}
for(const key of ['MESSAGE_RECEIVED','MESSAGE_SENT','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_DELETED','MESSAGE_SWIPED','GENERATION_ENDED','MORE_MESSAGES_LOADED'])if(event_types[key])eventSource.on(event_types[key],queueHistoryRefresh);
const historyMessageStamp=message=>JSON.stringify([message?.mes,message?.name,message?.is_user,message?.is_system,message?.swipe_id]);
function historySelectionSnapshot(ids){const messages=liveChat();return {chatId:getCurrentChatId(),items:ids.map(id=>({id,message:messages[id],stamp:historyMessageStamp(messages[id])}))};}
function requireHistorySelection(snapshot){const messages=liveChat();if(getCurrentChatId()!==snapshot.chatId||snapshot.items.some(item=>messages[item.id]!==item.message||historyMessageStamp(messages[item.id])!==item.stamp))throw Error('所选楼层已变化，请重新选择');}
const toolbarStyle=document.createElement('style');
toolbarStyle.id='awm-history-toolbar-style';
toolbarStyle.textContent=`
#awm_chat_history_manager_modal .awm-history-toolbar{gap:6px!important;flex-wrap:wrap!important;flex:none;min-width:0}
#awm_chat_history_manager_modal .awm-history-toolbar>button.menu_button{
 display:inline-flex!important;align-items:center!important;justify-content:center!important;
 flex:0 0 auto!important;box-sizing:border-box!important;width:2.4em!important;min-width:2.4em!important;max-width:none!important;
 height:3.6em!important;min-height:3.6em!important;padding:6px 0!important;margin:0!important;
 white-space:nowrap!important;word-break:normal!important;overflow-wrap:normal!important;writing-mode:vertical-rl!important;text-orientation:upright!important;
 font-size:.9em!important;line-height:1.2!important;border-radius:5px!important;
}
`;
document.getElementById(toolbarStyle.id)?.remove();document.head.append(toolbarStyle);

$(() => {
  setTimeout(() => {
    const anchor = $(".options-content").find("hr").last();
    if (!$("#option_awm_chat_history_manager").length) {
      const menuBtn = $("<a>", {
        id: "option_awm_chat_history_manager",
        class: "interactable",
        tabindex: 0
      })
        .append($("<i>", { class: "fa-lg fa-solid fa-history" }))
        .append($("<span>").text("聊天记录管理"));

      let renderedHistory=[];
      function renderMessageList(container) {
        const previous=renderedHistory;
        const chosen=new Set(container.find('.awm-chat-history-checkbox:checked').map(function(){return Number($(this).data('message-id'));}).get());
        renderedHistory=liveChat().map(message=>({message,stamp:historyMessageStamp(message)}));
        container.empty();
        try {
          const lastId = getLastMessageId();
          let messages = getChatMessages(`0-${lastId}`);
          messages = messages.slice().reverse();
          if (messages.length === 0) {
            container.append('<div style="color:#888;text-align:center;">暂无聊天记录</div>');
            return;
          }
          messages.forEach((msg) => {
            const isHidden = msg.is_hidden;
            const item = $("<div>", {
              class: "info-block" + (isHidden ? " awm-chat-history-hidden" : ""),
              css: {
                "border-radius": "8px",
                margin: "6px 0",
                padding: "6px 8px",
                background: isHidden ? "rgba(180,180,180,0.18)" : "rgba(163, 201, 241, 0.2)",
                "border-left": isHidden ? "4px solid #aaa" : "4px solid var(--SmartThemeQuoteColor)",
                "box-shadow": "0 1px 4px 0 var(--black30a)",
                "font-size": "0.95em",
                transition: "background 0.2s",
                "word-break": "break-all",
                "white-space": "nowrap",
                overflow: "hidden",
                "text-overflow": "ellipsis",
                cursor: "pointer",
                display: "flex",
                "align-items": "center",
                gap: "4px"
              },
              title: `[${msg.role}] ${msg.name}: ${msg.message}` + (isHidden ? "（已隐藏）" : ""),
              mouseenter: function () {
                if (!isHidden) $(this).css("background", "rgba(225, 138, 36, 0.12)");
              },
              mouseleave: function () {
                if (!isHidden) $(this).css("background", "rgba(163, 201, 241, 0.2)");
              }
            });

            const checkbox = $("<input>", {
              type: "checkbox",
              class: "awm-chat-history-checkbox",
              css: { margin: "0 8px 0 0", flex: "0 0 auto" },
              "data-message-id": msg.message_id
            });

            const old=previous[msg.message_id],now=renderedHistory[msg.message_id];
            checkbox.prop('checked',chosen.has(msg.message_id)&&old?.message===now?.message&&old?.stamp===now?.stamp);
            item.on("click", function (e) {
              if (!$(e.target).is("input[type='checkbox']")) {
                checkbox.prop("checked", !checkbox.prop("checked"));
              }
            });

            item.append(checkbox);
            item.append(`<span style='color:var(--SmartThemeEmColor);margin-right:8px;'>#${msg.message_id}</span>`);
            item.append(
              (isHidden ? "<span style='color:#b00;font-weight:bold;margin-right:6px;'>[已隐藏]</span>" : "") +
                `<span style='color:var(--SmartThemeEmColor);'>[${msg.role}]</span> <b style='color:var(--SmartThemeQuoteColor);'>${_.escape(msg.name)}</b>: <span>${_.escape(msg.message)}</span>`
            );
            container.append(item);
          });
        } catch (err) {
          container.append('<div style="color:red;">加载消息失败</div>');
        }
      }

      function execCopyInDoc(doc, text) {
        try {
          const el = doc.createElement("textarea");
          el.value = text;
          el.setAttribute("aria-hidden", "true");
          el.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:none;outline:none;opacity:0.01;pointer-events:none;z-index:999999;";
          doc.body.appendChild(el);
          el.focus({ preventScroll: true });
          el.select();
          const ok = doc.execCommand("copy");
          doc.body.removeChild(el);
          return Boolean(ok);
        } catch (e) {
          return false;
        }
      }

      async function copyTextDirect(text) {
        const clipboards = [];
        try {
          if (window.top && window.top.navigator && window.top.navigator.clipboard && window.top.navigator.clipboard.writeText) {
            clipboards.push(window.top.navigator.clipboard);
          }
        } catch (e) {}
        try {
          if (window.parent && window.parent.navigator && window.parent.navigator.clipboard && window.parent.navigator.clipboard.writeText) {
            if (!clipboards.includes(window.parent.navigator.clipboard)) {
              clipboards.push(window.parent.navigator.clipboard);
            }
          }
        } catch (e) {}
        if (navigator.clipboard && navigator.clipboard.writeText && !clipboards.includes(navigator.clipboard)) {
          clipboards.push(navigator.clipboard);
        }

        for (const cb of clipboards) {
          try {
            await cb.writeText(text);
            return true;
          } catch (e) {}
        }

        try {
          if (window.top && window.top.document && execCopyInDoc(window.top.document, text)) return true;
        } catch (e) {}
        try {
          if (window.parent && window.parent.document && execCopyInDoc(window.parent.document, text)) return true;
        } catch (e) {}
        return execCopyInDoc(document, text);
      }

      function showManualCopyModal(text, count) {
        $("#awm_chat_history_manual_copy_modal").remove();
        const dialog = $("<dialog>", {
          id: "awm_chat_history_manual_copy_modal",
          class: "awm-chat-history-dialog",
          open: true,
          css: {
            "z-index": 30005,
            position: "fixed",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            margin: "0",
            width: "90vw",
            "max-width": "520px",
            padding: "16px"
          }
        });
        const body = $("<div>", { class: "popup-body" });
        body.append(
          $("<div>", { class: "popup-content" }).append(
            $("<h3>").text(`当前环境拦截了自动复制，请手动复制（共 ${count} 条）`),
            $("<textarea>", {
              css: {
                width: "100%",
                height: "220px",
                "margin-top": "10px",
                padding: "8px",
                "font-size": "0.9em",
                "border-radius": "6px"
              }
            }).val(text)
          )
        );
        const controls = $("<div>", { class: "popup-controls" });
        const closeBtn = $("<div>", {
          class: "menu_button interactable",
          text: "关闭",
          click: () => dialog.remove()
        });
        controls.append(closeBtn);
        body.append(controls);
        dialog.append(body);
        $("body").append(dialog);
        dialog.find("textarea").focus().select();
      }

      menuBtn.on("click", () => {
        if (document.documentElement.dataset.awmHistoryManager === 'off') return;
        $("#options").hide();
        let listContainer;
        let modal = $("#awm_chat_history_manager_modal");
        if (modal.length) {
          listContainer = $("#awm_chat_history_message_list");
          renderMessageList(listContainer);
          modal.show();
          refreshOpenHistory=()=>renderMessageList(listContainer);
          return;
        }

        modal = $("<div>", {
          id: "awm_chat_history_manager_modal",
          class: "popup",
          css: {
            position: "absolute",
            top: "0",
            left: "0",
            right: "0",
            bottom: "0",
            margin: "auto",
            display: "flex",
            "flex-direction": "column",
            "align-items": "stretch",
            "justify-content": "flex-start",
            "z-index": 9999,
            padding: "0",
            background: "var(--SmartThemeBlurTintColor)",
            "backdrop-filter": "blur(var(--SmartThemeBlurStrength))",
            "box-shadow": "0 0 14px var(--black70a)",
            border: "1px solid var(--SmartThemeBorderColor)",
            "border-radius": "10px",
            width: "var(--sheldWidth)",
            "max-height": "90vh",
            "min-height": "250px",
            overflow: "hidden",
            color: "var(--SmartThemeBodyColor)",
            "font-family": "var(--mainFontFamily)",
            "font-size": "var(--mainFontSize)"
          }
        });

        modal.append(
          "<style>@media screen and (max-width: 999px){#awm_chat_history_manager_modal{position:fixed !important;top:0 !important;left:0 !important;right:0 !important;bottom:0 !important;transform:none !important;margin:0 !important;width:100% !important;max-width:none !important;height:100vh !important;max-height:100vh !important;min-height:100vh !important;overflow-y:auto !important;border-radius:0 !important;border:none !important;box-shadow:none !important}#awm_chat_history_manager_modal .floating_panel_close{top:10px !important;right:10px !important;z-index:10005 !important;font-size:22px !important;background:rgba(0,0,0,.2) !important;border-radius:50% !important;padding:5px !important;width:32px !important;height:32px !important;display:flex !important;align-items:center !important;justify-content:center !important;opacity:.8 !important}#awm_chat_history_manager_modal>div:first-of-type{padding-right:45px !important;justify-content:flex-start !important;flex-wrap:wrap !important;gap:5px !important}#awm_chat_history_manager_modal>div:nth-of-type(2){padding-right:40px !important}#awm_chat_history_manager_modal .menu_button{padding:3px 8px !important;margin:2px !important;font-size:.85em !important}#awm_chat_history_manager_modal #awm_chat_history_message_list{flex:1 1 auto !important;max-height:none !important;overflow-y:auto !important}.awm-chat-history-dialog{position:fixed !important;top:40vh !important;left:50% !important;transform:translate(-50%, -50%) !important;margin:0 !important;max-height:90vh !important;overflow-y:auto !important;background:var(--SmartThemeBlurTintColor) !important;-webkit-backdrop-filter:blur(var(--SmartThemeBlurStrength)) !important;backdrop-filter:blur(var(--SmartThemeBlurStrength)) !important;border:1px solid var(--SmartThemeBorderColor) !important;border-radius:8px !important;color:var(--SmartThemeBodyColor) !important}.awm-chat-history-dialog .popup-content{max-width:100% !important;padding:10px !important}.awm-chat-history-dialog .popup-content h3{font-size:1.1em !important;margin:8px 0 !important}.awm-chat-history-dialog .popup-controls{display:flex !important;flex-wrap:wrap !important;justify-content:center !important;padding:8px !important}.awm-chat-history-dialog .popup-controls .menu_button{margin:5px 8px !important;min-width:70px !important}.awm-chat-history-dialog .popup-input{margin:12px auto !important;display:block !important}}.awm-chat-history-dialog{position:fixed !important;top:50% !important;left:50% !important;transform:translate(-50%, -50%) !important;margin:0 !important;max-height:90vh !important;overflow-y:auto !important;z-index:30000 !important;background:var(--SmartThemeBlurTintColor) !important;-webkit-backdrop-filter:blur(var(--SmartThemeBlurStrength)) !important;backdrop-filter:blur(var(--SmartThemeBlurStrength)) !important;border:1px solid var(--SmartThemeBorderColor) !important;border-radius:8px !important;color:var(--SmartThemeBodyColor) !important;box-shadow:0 0 14px var(--black70a) !important}.awm-chat-history-dialog .popup-content{padding:16px !important}.awm-chat-history-dialog .popup-controls{padding:10px 16px 16px !important;display:flex !important;justify-content:center !important;gap:16px !important}.awm-chat-history-dialog .popup-input{margin:16px auto !important;display:block !important}@media screen and (min-width: 1000px){#awm_chat_history_insert_modal,#awm_chat_history_delete_confirm,#awm_chat_history_move_confirm{width:400px !important;max-width:400px !important;min-width:400px !important;padding:20px !important}#awm_chat_history_insert_modal textarea{width:100% !important;min-height:120px !important;padding:8px !important}#awm_chat_history_insert_modal select,#awm_chat_history_insert_modal input{padding:5px 8px !important;margin-bottom:12px !important}#awm_chat_history_delete_confirm .popup-body,#awm_chat_history_move_confirm .popup-body{width:100% !important}#awm_chat_history_delete_confirm .popup-content,#awm_chat_history_move_confirm .popup-content{text-align:center !important}#awm_chat_history_delete_confirm h3,#awm_chat_history_move_confirm h3{font-size:16px !important;margin:10px 0 !important}.awm-chat-history-dialog .menu_button{padding:6px 18px !important;min-width:90px !important}}</style>"
        );

        const toolbar = $("<div>", {
          class: "awm-history-toolbar",
          css: {
            display: "flex",
            "align-items": "center",
            "justify-content": "center",
            padding: "8px 16px 4px 16px",
            "border-bottom": "1px solid var(--SmartThemeBorderColor)",
            background: "none",
            "user-select": "none",
            gap: "8px",
            position: "relative",
            "z-index": 1,
            "flex-wrap": "wrap"
          }
        });

        const btnStyle = {
          background: "var(--SmartThemeBlurTintColor)",
          color: "var(--SmartThemeBodyColor)",
          border: "1px solid var(--SmartThemeBorderColor)",
          "border-radius": "5px",
          padding: "4px 10px",
          "font-size": "0.9em",
          cursor: "pointer",
          "font-weight": "bold",
          transition: "background 0.2s",
          margin: "2px"
        };

        const btnSelectAll = $("<button>", { text: "全选", class: "menu_button", css: btnStyle });
        const btnInvert = $("<button>", { text: "反选", class: "menu_button", css: btnStyle });
        const btnRange = $("<button>", { text: "连选", class: "menu_button", css: btnStyle });
        const btnShow = $("<button>", { text: "显示", class: "menu_button", css: btnStyle });
        const btnHide = $("<button>", { text: "隐藏", class: "menu_button", css: btnStyle });
        const btnMove = $("<button>", { text: "移动", class: "menu_button", css: btnStyle });
        const btnInsert = $("<button>", { text: "插入", class: "menu_button", css: btnStyle });
        const btnCopy = $("<button>", { text: "复制", class: "menu_button", css: btnStyle });
        const btnExport = $("<button>", { text: "导出", class: "menu_button", css: btnStyle });
        const btnDelete = $("<button>", {
          text: "删除",
          class: "menu_button",
          css: {
            ...btnStyle,
            background: "var(--crimson70a)",
            border: "none"
          },
          mouseenter: function () {
            $(this).css("background", "var(--fullred)");
          },
          mouseleave: function () {
            $(this).css("background", "var(--crimson70a)");
          }
        });

        const btnJump=$('<button>',{text:'跳转',class:'menu_button awm-floor-jump',css:btnStyle});
        btnJump.on('click',async()=>{
          const ids=listContainer.find('.awm-chat-history-checkbox:checked').map(function(){return Number($(this).data('message-id'));}).get();
          if(ids.length!==1)return toastr.warning('跳转时请只勾选一个楼层');
          try{await jumpToFloor(ids[0]);modal.hide();}catch(e){toastr.warning(e.message);}
        });
        toolbar.append(btnJump);
        toolbar.append(btnSelectAll, btnInvert, btnRange, btnShow, btnHide, btnMove, btnInsert, btnCopy, btnExport, btnDelete);
        modal.append(toolbar);

        const title = $("<div>", {
          css: {
            width: "100%",
            padding: "0 16px",
            "font-size": "1.2em",
            "font-weight": "bold",
            "letter-spacing": "1px",
            color: "var(--SmartThemeQuoteColor)",
            background: "none",
            "user-select": "none",
            position: "relative",
            "text-align": "center",
            "margin-top": "4px",
            "margin-bottom": "4px"
          }
        }).text("聊天记录管理");
        modal.append(title);

        const closeBtn = $("<button>", {
          html: '<i class="fa fa-times"></i>',
          class: "floating_panel_close",
          css: {
            position: "absolute",
            top: "14px",
            right: "18px",
            "font-size": "20px",
            background: "transparent",
            border: "none",
            cursor: "pointer",
            color: "var(--SmartThemeBodyColor)",
            "z-index": 10002,
            transition: "opacity 0.2s",
            opacity: 0.6
          },
          mouseenter: function () {
            $(this).css("opacity", 1);
          },
          mouseleave: function () {
            $(this).css("opacity", 0.6);
          },
          click: () => modal.hide()
        });
        modal.append(closeBtn);

        listContainer = $("<div>", {
          id: "awm_chat_history_message_list",
          class: "scrollableInnerFull",
          css: {
            flex: "1 1 auto",
            padding: "8px 12px 16px 12px",
            "overflow-y": "auto",
            background: "none",
            "min-height": "120px",
            "max-height": "calc(80vh - 100px)"
          }
        });
        modal.append(listContainer);
        refreshOpenHistory=()=>renderMessageList(listContainer);
        // Refresh before a toolbar action reads IDs. Appending preserves valid
        // selection; edits, deletion and reordering invalidate changed rows.
        toolbar[0].addEventListener('click',()=>renderMessageList(listContainer),true);
        renderMessageList(listContainer);
        $("body").append(modal);

        // 全选
        btnSelectAll.on("click", function () {
          const boxes = listContainer.find(".awm-chat-history-checkbox");
          const allChecked = boxes.length > 0 && boxes.filter(":checked").length === boxes.length;
          boxes.prop("checked", !allChecked);
        });

        // 反选
        btnInvert.on("click", function () {
          listContainer.find(".awm-chat-history-checkbox").each(function () {
            $(this).prop("checked", !$(this).prop("checked"));
          });
        });

        // 连选
        btnRange.on("click", function () {
          const boxes = listContainer.find(".awm-chat-history-checkbox");
          const checked = boxes.filter(":checked");
          if (checked.length !== 2) return void toastr.warning("请先选中两条消息再连选");
          const idx1 = boxes.index(checked[0]);
          const idx2 = boxes.index(checked[1]);
          if (idx1 === -1 || idx2 === -1) return;
          boxes.slice(Math.min(idx1, idx2), Math.max(idx1, idx2) + 1).prop("checked", true);
        });

        let visibilityPending = false;
        async function setSelectedVisibility(hidden) {
          if (visibilityPending) return;
          const checked = listContainer.find(".awm-chat-history-checkbox:checked");
          const label = hidden ? '隐藏' : '显示';
          if (!checked.length) return void toastr.warning(`请先选择要${label}的消息`);

          const ids = checked.map(function () { return Number($(this).data("message-id")); }).get().sort((a, b) => a - b);
          const snapshot = historySelectionSnapshot(ids);
          if (snapshot.items.some(item => !item.message || renderedHistory[item.id]?.message !== item.message
            || renderedHistory[item.id]?.stamp !== item.stamp)) {
            toastr.error('所选楼层已变化，请重新选择');
            renderMessageList(listContainer);
            return;
          }
          const ranges = [];
          for (const item of snapshot.items) {
            const previous = ranges.at(-1);
            if (previous?.at(-1).id === item.id - 1) previous.push(item);
            else ranges.push([item]);
          }

          visibilityPending = true;
          let verified = 0;
          try {
            for (const items of ranges) {
              if (document.documentElement.dataset.awmHistoryManager === 'off') throw Error('聊天记录管理已关闭');
              requireHistorySelection({chatId: snapshot.chatId, items});
              const start = items[0].id;
              const end = items.at(-1).id;
              await triggerSlash(`/${hidden ? 'hide' : 'unhide'} ${start === end ? start : `${start}-${end}`}`);
              if (getCurrentChatId() !== snapshot.chatId) throw Error('聊天已切换，请重新选择');
              const messages = liveChat();
              if (items.some(({id, message}) => messages[id] !== message || Boolean(message.is_system) !== hidden)) {
                throw Error(`酒馆未确认第 ${start === end ? start : `${start}–${end}`} 楼的${label}状态`);
              }
              verified += items.length;
            }
            console.debug('[鱼板面] 聊天记录提示词可见性已更新', {hidden, count: verified});
            toastr.success(`已${label}${verified}条消息`);
          } catch (error) {
            console.warn('[鱼板面] 聊天记录提示词可见性核对未通过', {hidden, verified, requested: ids.length, error});
            toastr.error(verified ? `已确认${label}${verified}条。剩余未确认：${error.message}` : error.message);
          } finally {
            visibilityPending = false;
            if (listContainer[0]?.isConnected && getCurrentChatId() === snapshot.chatId) renderMessageList(listContainer);
          }
        }
        btnHide.attr('title', '从发送给 AI 的提示词中排除所选消息')
          .on('click', () => setSelectedVisibility(true));
        btnShow.attr('title', '允许所选消息重新进入发送给 AI 的提示词')
          .on('click', () => setSelectedVisibility(false));

        // Delete once; distinguish deletion errors from rendering errors.
        btnDelete.on('click',async function(event){
          event.preventDefault();event.stopPropagation();
          if(btnDelete.prop('disabled'))return;
          const ids=listContainer.find('.awm-chat-history-checkbox:checked').map(function(){return Number($(this).data('message-id'));}).get();
          if(!ids.length)return toastr.warning('请先选择要删除的消息');
          const identity=getCurrentChatId(),selection=historySelectionSnapshot(ids);
          btnDelete.prop('disabled',true);
          try{
            const message=document.createElement('div');message.textContent='确定删除选中的 '+ids.length+' 条消息？此操作不可撤销。';
            const confirmed=await callGenericPopup(message,POPUP_TYPE.CONFIRM,null,{okButton:'删除',cancelButton:'取消'});
            if(!confirmed)return;
            if(getCurrentChatId()!==identity)throw Error('聊天已切换，请重新选择');
            requireHistorySelection(selection);
            const result=await deleteSelectedMessages(ids);
            if(result.switched)return;
            renderMessageList(listContainer);
            toastr.success('删除成功');
            if(result.refreshError)toastr.warning('消息已删除，聊天显示刷新失败；请重新打开聊天，不要再次删除');
          }catch(error){console.error('[鱼板面] 删除失败',error);toastr.error(error.message||'删除失败');}
          finally{btnDelete.prop('disabled',false);if(getCurrentChatId()===identity)renderMessageList(listContainer);}
        });

        // 插入
        btnInsert.on("click", function () {
          if ($("#awm_chat_history_insert_modal").length) return void $("#awm_chat_history_insert_modal").show();
          const dialog = $("<div>", {
            id: "awm_chat_history_insert_modal",
            class: "awm-chat-history-dialog",
            css: {
              position: "fixed",
              top: 0.4 * window.innerHeight + "px",
              left: "50%",
              transform: "translate(-50%, -50%)",
              "z-index": 20001,
              margin: "0",
              background: "var(--SmartThemeBlurTintColor)",
              "box-shadow": "0 0 14px var(--black70a)",
              border: "1px solid var(--SmartThemeBorderColor)",
              "border-radius": "10px",
              padding: "16px 24px 12px 24px",
              width: "auto",
              "min-width": "280px",
              "max-width": "90vw",
              "max-height": "85vh",
              "overflow-y": "auto",
              color: "var(--SmartThemeBodyColor)",
              "font-family": "var(--mainFontFamily)",
              "font-size": "var(--mainFontSize)"
            }
          });
          dialog.append(
            $("<div>", {
              text: "插入新消息",
              css: { "font-weight": "bold", "font-size": "1.1em", color: "var(--SmartThemeQuoteColor)", "margin-bottom": "12px" }
            })
          );
          const roleSel = $("<select>", { css: { "margin-bottom": "12px", width: "100%", padding: "4px", "font-size": "1em" } })
            .append('<option value="user">user</option>', '<option value="assistant">assistant</option>');
          dialog.append($("<div>").append("角色: ", roleSel));
          const textArea = $("<textarea>", { placeholder: "请输入消息内容", css: { width: "100%", "min-height": "60px", "margin-bottom": "12px", "font-size": "1em", padding: "4px" } });
          dialog.append($("<div>").append("内容: ", textArea));
          const posInput = $("<input>", { type: "number", min: 0, step: 1, val: 0, css: { width: "80px", "margin-bottom": "12px", "font-size": "1em", padding: "4px" } });
          dialog.append($("<div>").append("插入到编号: ", posInput));
          const controls = $("<div>", { css: { "text-align": "center", "margin-top": "16px", display: "flex", "justify-content": "center", gap: "12px" } });
          const okBtn = $("<button>", { text: "插入", class: "menu_button", css: { background: "var(--okGreen70a)", "min-width": "80px" } });
          const cancelBtn = $("<button>", { text: "取消", class: "menu_button", css: { background: "var(--crimson70a)", "min-width": "80px" } });
          controls.append(okBtn, cancelBtn);
          dialog.append(controls);
          $("body").append(dialog);
          cancelBtn.on("click", () => dialog.hide());
          okBtn.on("click", async () => {
            const role = roleSel.val() === "assistant" ? "assistant" : "user";
            const message = String(textArea.val());
            const insertAt = Number(posInput.val());
            if (message && !isNaN(insertAt)) {
              try {
                await createChatMessages([{ role, message }], { insert_at: insertAt });
                toastr.success("插入成功");
                dialog.hide();
                renderMessageList(listContainer);
              } catch (e) {
                toastr.error("插入失败");
              } finally {renderMessageList(listContainer); }
            } else {
              toastr.warning("请填写完整");
            }
          });
        });

        // 复制
        btnCopy.on("click", async function () {
          const selected = listContainer.find(".awm-chat-history-checkbox:checked");
          if (selected.length === 0) return void toastr.warning("请先选择要复制的消息");
          const ids = selected.map(function () { return Number($(this).data("message-id")); }).get();

          let messages;
          try {
            messages = getChatMessages(`0-${getLastMessageId()}`);
          } catch (e) {
            return void toastr.error("读取聊天记录失败");
          }

          const selectedMsgs = messages
            .filter((msg) => ids.includes(Number(msg.message_id)))
            .sort((a, b) => Number(a.message_id) - Number(b.message_id));

          const content = selectedMsgs.map((msg) => msg.message ?? "").join("\n\n");
          if (!content) return void toastr.warning("没有可复制的消息内容");

          const copied = await copyTextDirect(content);
          renderMessageList(listContainer);
          if (copied) {
            toastr.success(`已复制${selectedMsgs.length}条消息`);
          } else {
            showManualCopyModal(content, selectedMsgs.length);
          }
        });

        // 导出 TXT
        btnExport.on("click", function () {
          const selected = listContainer.find(".awm-chat-history-checkbox:checked");
          if (selected.length === 0) return void toastr.warning("请先选择要导出的消息");
          const ids = selected.map(function () { return Number($(this).data("message-id")); }).get();

          let messages;
          try {
            messages = getChatMessages(`0-${getLastMessageId()}`);
          } catch (e) {
            return void toastr.error("读取聊天记录失败");
          }

          const selectedMsgs = messages
            .filter((msg) => ids.includes(Number(msg.message_id)))
            .sort((a, b) => Number(a.message_id) - Number(b.message_id));

          if (selectedMsgs.length === 0) return void toastr.warning("没有可导出的消息内容");

          const txtContent = selectedMsgs
            .map((msg) => {
              const hiddenTag = msg.is_hidden ? " [已隐藏]" : "";
              return `#${msg.message_id}${hiddenTag} [${msg.role}] ${msg.name || ""}:\n${msg.message ?? ""}`;
            })
            .join("\n\n----------------------------------------\n\n");

          try {
            const blob = new Blob(["\uFEFF" + txtContent], { type: "text/plain;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            const now = new Date();
            const pad = (n) => String(n).padStart(2, "0");
            const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
            a.href = url;
            a.download = `聊天记录导出_${selectedMsgs.length}条_${timestamp}.txt`;
            a.style.display = "none";
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
            }, 500);
            toastr.success(`已导出 ${selectedMsgs.length} 条消息为 TXT`);
          } catch (err) {
            toastr.error("导出 TXT 失败");
          } finally {renderMessageList(listContainer); }
        });

        // 移动
        btnMove.on("click", function () {
          const checked = listContainer.find(".awm-chat-history-checkbox:checked");
          if (checked.length === 0) return void toastr.warning("请先选择要移动的消息");
          const ids = checked.map(function () { return $(this).data("message-id"); }).get();
          if (ids.length === 0) return;
          ids.sort((a,b)=>a-b);
          if(ids.some((id,i)=>i>0&&id!==ids[i-1]+1))return toastr.warning('移动操作请连续勾选楼层，避免移动未选消息');
          const moveSelection=historySelectionSnapshot(ids);
          $("#awm_chat_history_move_confirm").remove();
          const dialog = $("<dialog>", {
            id: "awm_chat_history_move_confirm",
            class: "awm-chat-history-dialog",
            open: true,
            css: {
              "z-index": 20001,
              position: "fixed",
              top: 0.4 * window.innerHeight + "px",
              left: "50%",
              transform: "translate(-50%, -50%)",
              margin: "0",
              "max-width": "95vw",
              width: "auto"
            }
          });
          const body = $("<div>", { class: "popup-body" });
          body.append(
            $("<div>", { class: "popup-content" }).append(
              $("<h3>").text(`将选中的${ids.length}条消息移动到哪一楼之前？`),
              $("<div>").text("请输入目标楼层号（0为最前，最大为最后一楼+1）")
            )
          );
          const input = $("<input>", {
            type: "number",
            min: 0,
            step: 1,
            class: "popup-input text_pole result-control",
            css: { width: "120px", "font-size": "1em", margin: "16px auto", display: "block", "text-align": "center" },
            val: 0
          });
          body.append(input);
          const controls = $("<div>", { class: "popup-controls" });
          const okBtn = $("<div>", {
            class: "popup-button-ok menu_button result-control menu_button_default interactable",
            text: "是",
            tabindex: 0,
            css: { display: "inline-block", margin: "0 12px" },
            click: async function () {
              const target = Number(input.val());
              if (isNaN(target) || target < 0) return void toastr.warning("请输入有效的楼层号");
              let start, end;
              dialog.remove();
              if (ids.length === 1) {
                start = ids[0];
                end = ids[0] + 1;
              } else {
                ids.sort((a, b) => a - b);
                start = ids[0];
                end = ids[ids.length - 1] + 1;
              }
              try {
                requireHistorySelection(moveSelection);
                await rotateChatMessages(target, start, end);
                toastr.success("移动成功");
                renderMessageList(listContainer);
              } catch (e) {
                toastr.error(e.message||"移动失败");
              } finally {renderMessageList(listContainer); }
            }
          });
          const cancelBtn = $("<div>", {
            class: "popup-button-cancel menu_button result-control interactable",
            text: "否",
            tabindex: 0,
            css: { display: "inline-block", margin: "0 12px" },
            click: function () { dialog.remove(); }
          });
          controls.append(okBtn, cancelBtn);
          body.append(controls);
          dialog.append(body);
          dialog.on("keydown", function (e) { if (e.key === "Escape") dialog.remove(); });
          $("body").append(dialog);
          input.focus();
        });
      });

      if(anchor.length)menuBtn.insertBefore(anchor);else $('.options-content').append(menuBtn);
    }
  }, 1000);
});
