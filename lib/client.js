/**
 * dsh-usage-stats — browser half.
 *
 * Hand-written `__ModuleLoader__` bundle (no build step): a sidebar footer
 * action that opens a floating panel with provider balances, subscription
 * quota windows, a Codex-style blue daily token-usage heatmap, per-day
 * provider/model breakdowns, and cache hit rates. Data comes from the server
 * half's loopback-only endpoints via same-origin fetch.
 */
window.__ModuleLoader__.load({
	id: "dsh-usage-stats",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		let primitives = require("@deepseek-ai/dsh-client-ui-primitives");

		//#region css
		const css = [
			// 底栏三块各占一行的布局由 dsh-gitea-watch 的 [data-gitea-compact] !important 规则统一控制，
			// 那是唯一能压过官方 3 列等分的地方；本插件不再重复声明，避免两处打架。
			".usg_layer{flex:1 1 auto;min-width:0;width:100%;align-items:center;height:49px;margin:8px 0 0;display:flex;position:relative}",
			// DSH 0.3 的官方 sidebar.footer.action 是一个单行 flex（.footerActions{display:flex}），
			// 每个插件只是其中一个子项。这里若继续 width:100%，三项（gitea-watch/todo-panel/
			// usage-stats）会各占 1/3 互相压扁并换行。改为 flex:1 1 0 + min-width:0，让 flex 分配宽度。
			
			".usg_footerButtons{align-items:center;width:100%;min-width:0;display:flex}",
			".usg_badge{flex:1 1 0;min-width:0;width:100%;height:49px;color:var(--dsw-alias-label-primary);cursor:pointer;background:0 0;border:none;border-radius:12px;align-items:center;gap:8px;padding:0 8px 0 6px;font-family:inherit;font-size:14px;display:inline-flex;overflow:hidden}",
			".usg_badge:hover{background:var(--dsw-alias-interactive-bg-hover-solid)}",
			".usg_badge[data-active]{background:var(--dsw-alias-interactive-bg-hover)}",
			".usg_badgeLabel{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}",
			".usg_badgeCount{color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;flex:none;margin-left:auto;font-size:12px;line-height:16px;white-space:pre-line;text-align:right}",
			".usg_layer.usg_rail{width:36px;height:36px;margin:0}",
			".usg_layer.usg_rail .usg_badge{border-radius:50%;justify-content:center;gap:0;width:36px;height:36px;padding:0}",
			".usg_layer.usg_rail .usg_footerButtons{flex-direction:column;gap:2px}",
			".usg_panel{z-index:30;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);width:440px;max-width:calc(100vw - 24px);max-height:min(940px,calc(100vh - 116px));max-height:min(940px,calc(100dvh - 116px));border-radius:14px;box-shadow:0 18px 44px rgba(15,17,21,.22),0 2px 8px rgba(15,17,21,.12);flex-direction:column;display:flex;position:fixed;bottom:96px;left:12px;overflow:hidden;--usg-blue:#2563eb;--usg-idle-fg:#15803d;--usg-idle-bg:#15803d14;--usg-idle-bd:#15803d3d;--usg-peak-fg:#b45309;--usg-peak-bg:#b4530914;--usg-peak-bd:#b453093d;--usg-card-bg:color-mix(in srgb,var(--dsw-alias-label-primary) 4.5%,transparent);--usg-chip-bg:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);--usg-track:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);--usg-cellEmpty:color-mix(in srgb,var(--dsw-alias-label-primary) 3%,transparent);--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}",
			"body[data-ds-dark-theme] .usg_panel{--usg-blue:#5686fe;--usg-idle-fg:#4ed17e;--usg-idle-bg:#22c55e24;--usg-idle-bd:#22c55e59;--usg-peak-fg:#f7ad31;--usg-peak-bg:#f59e0b26;--usg-peak-bd:#f59e0b59;box-shadow:0 18px 44px rgba(0,0,0,.5),0 2px 10px rgba(0,0,0,.32)}",
			"@media (max-width:560px){.usg_panel{left:8px;right:8px;width:auto;max-width:none;bottom:calc(72px + env(safe-area-inset-bottom,0px));max-height:calc(100vh - 88px);max-height:calc(100dvh - 88px)}}",
			".usg_header{box-sizing:border-box;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none;justify-content:space-between;align-items:center;gap:8px;padding:7px 9px 7px 12px;display:flex}",
			".usg_headerLeft{align-items:center;gap:8px;min-width:0;display:flex}",
			".usg_titleCol{flex-direction:column;min-width:0;display:flex;gap:0}",
			".usg_title{color:var(--dsw-alias-label-primary);font-size:13px;font-weight:600;line-height:18px;white-space:nowrap}",
			".usg_titleMeta{color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;font-size:10px;line-height:13px;font-variant-numeric:tabular-nums}",
			".usg_headerActions{align-items:center;gap:2px;display:flex}",
			".usg_iconButton{cursor:pointer;width:24px;height:24px;color:var(--dsw-alias-label-tertiary);background:0 0;border:none;border-radius:6px;justify-content:center;align-items:center;padding:0;display:inline-flex}",
			".usg_iconButton:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}",
			".usg_body{flex:1;min-height:0;padding:2px 13px 10px;overflow-y:auto;overscroll-behavior:contain}",
			".usg_section{margin-top:8px}",
			".usg_sectionRow{justify-content:space-between;align-items:center;gap:8px;margin:0 0 6px;display:flex}",
			".usg_sectionTitle{color:var(--dsw-alias-label-secondary);font-size:10.5px;font-weight:500;line-height:14px;margin:0}",
			".usg_sectionMeta{color:var(--dsw-alias-label-tertiary);white-space:nowrap;font-size:9.5px;line-height:14px}",
			".usg_hitInline{color:var(--dsw-alias-label-tertiary);white-space:nowrap;font-size:10px;line-height:14px}",
			".usg_hitInline b{color:var(--dsw-alias-label-secondary);font-weight:600;font-variant-numeric:tabular-nums}",
			".usg_note{color:var(--dsw-alias-label-tertiary);margin:4px 0;font-size:11px;line-height:17px}",
			".usg_error{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);border-radius:8px;justify-content:space-between;align-items:flex-start;gap:8px;margin:4px 0;padding:7px 8px;font-size:11px;line-height:17px;display:flex}",
			".usg_retry{color:inherit;font:inherit;cursor:pointer;background:0 0;border:none;flex:none;padding:0}",
			".usg_providerRow{justify-content:space-between;align-items:center;gap:8px;margin:8px 0 5px;display:flex}",
			".usg_providerRow .usg_sectionTitle{margin:0}",
			".usg_providerSelect{box-sizing:border-box;max-width:170px;min-width:0;color:var(--dsw-alias-label-primary);background:var(--usg-chip-bg);border:1px solid var(--dsw-alias-border-l2);border-radius:7px;padding:1px 4px;font:inherit;font-size:10.5px;line-height:16px}",
			".usg_accountGrid{flex-direction:column;gap:8px;display:flex}",
			".usg_accountCard{--usg-providerAccent:#2563eb;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1);background:var(--usg-card-bg);border-radius:12px;padding:8px 11px;flex-direction:column;gap:6px;display:flex}",
			".usg_accountCard[data-provider=deepseek],.usg_accountCard[data-provider=deepseek-official]{--usg-providerAccent:#2563eb}",
			".usg_accountCard[data-provider=opencode-go]{--usg-providerAccent:#00a67d}",
			".usg_accountCard[data-provider=zai],.usg_accountCard[data-provider=zai-coding-cn]{--usg-providerAccent:#7c5cf0}",
			".usg_accountCard[data-provider=openrouter]{--usg-providerAccent:#6366f1}",
			".usg_accountCard[data-provider=moonshotai],.usg_accountCard[data-provider=moonshotai-cn],.usg_accountCard[data-provider=kimi],.usg_accountCard[data-provider=kimi-coding]{--usg-providerAccent:#e07a1f}",
			".usg_accountHead{align-items:center;gap:8px;display:flex}",
			".usg_accountMark{width:22px;height:22px;color:#fff;background:var(--usg-providerAccent);border-radius:7px;flex:none;justify-content:center;align-items:center;font-size:9.5px;font-weight:700;letter-spacing:.02em;display:flex}",
			".usg_accountIdentity{min-width:0;flex:1;flex-direction:column;display:flex}",
			".usg_accountName{color:var(--dsw-alias-label-primary);font-size:12.5px;font-weight:600;line-height:17px}",
			".usg_accountPlan{color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;font-size:10px;line-height:13px;overflow:hidden}",
			".usg_accountStatus{color:var(--dsw-alias-label-tertiary);background:var(--usg-chip-bg);border:1px solid var(--dsw-alias-border-l1);border-radius:999px;flex:none;padding:1px 7px;font-size:9.5px;line-height:14px;white-space:nowrap}",
			".usg_accountStatus[data-status=ok]{color:var(--usg-providerAccent);background:color-mix(in srgb,var(--usg-providerAccent) 12%,transparent);border-color:color-mix(in srgb,var(--usg-providerAccent) 32%,transparent)}",
			".usg_quotaList{flex-direction:column;gap:8px;display:flex}",
			".usg_quotaRow{flex-direction:column;gap:4px;display:flex}",
			".usg_quotaMeta{align-items:baseline;gap:8px;display:flex}",
			".usg_quotaLabel{color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:15px}",
			".usg_quotaValue{color:var(--dsw-alias-label-primary);margin-left:auto;font-size:11px;font-weight:600;line-height:15px;font-variant-numeric:tabular-nums}",
			".usg_quotaReset{color:var(--dsw-alias-label-tertiary);font-size:9px;line-height:13px;white-space:nowrap}",
			".usg_quotaTrack{height:5px;background:var(--usg-track);border-radius:999px;overflow:hidden}",
			".usg_quotaFill{height:100%;background:var(--usg-providerAccent);border-radius:inherit;min-width:2px;transition:width .2s ease}",
			".usg_quotaEmpty{color:var(--dsw-alias-label-tertiary);margin:0;font-size:10.5px;line-height:16px}",
			".usg_balanceCard{border:1px solid var(--dsw-alias-border-l1);background:var(--usg-card-bg);border-radius:12px;padding:9px 11px;flex-direction:column;gap:6px;display:flex}",
			".usg_balanceMain{align-items:baseline;gap:7px;display:flex}",
			".usg_balanceAmount{color:var(--dsw-alias-label-primary);font-size:21px;font-weight:650;line-height:26px;font-variant-numeric:tabular-nums;letter-spacing:-.01em}",
			".usg_balanceStatus{align-items:center;gap:5px;font-size:11px;line-height:16px;display:inline-flex}",
			".usg_balanceOk{color:var(--dsw-alias-state-success-primary)}",
			".usg_balanceBad{color:var(--dsw-alias-state-error-primary)}",
			".usg_balanceRows{color:var(--dsw-alias-label-secondary);flex-direction:row;flex-wrap:wrap;gap:3px 14px;font-size:10.5px;line-height:15px;display:flex}",
			".usg_balanceRow{justify-content:flex-start;gap:4px;display:flex}",
			".usg_balanceRow span:last-child{color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}",
			".usg_statsRow{gap:7px;display:flex}",
			".usg_stat{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1);background:var(--usg-card-bg);border-radius:10px;flex:1;min-width:0;flex-direction:column;padding:5px 9px 6px;display:flex}",
			".usg_statValue{color:var(--dsw-alias-label-primary);font-size:14.5px;font-weight:600;line-height:20px;font-variant-numeric:tabular-nums;letter-spacing:-.01em;white-space:nowrap}",
			".usg_statLabel{color:var(--dsw-alias-label-tertiary);font-size:9.5px;line-height:14px}",
			".usg_costCard{border:1px solid var(--dsw-alias-border-l1);background:var(--usg-card-bg);border-radius:12px;margin-top:8px;padding:8px 11px;flex-direction:column;gap:6px;display:flex}",
			".usg_costTop{align-items:center;gap:7px;display:flex}",
			".usg_costValue{color:var(--dsw-alias-label-primary);font-size:19px;font-weight:650;line-height:25px;font-variant-numeric:tabular-nums;letter-spacing:-.01em}",
			".usg_costLabel{color:var(--dsw-alias-label-tertiary);font-size:10.5px;line-height:15px}",
			".usg_tariffChip{border:1px solid #0000;border-radius:999px;align-items:center;gap:5px;margin-left:auto;padding:2px 9px 2px 8px;font-size:11px;font-weight:600;line-height:16px;white-space:nowrap;display:inline-flex}",
			".usg_tariffChip[data-tariff=peak]{color:var(--usg-peak-fg);background:var(--usg-peak-bg);border-color:var(--usg-peak-bd)}",
			".usg_tariffChip[data-tariff=idle]{color:var(--usg-idle-fg);background:var(--usg-idle-bg);border-color:var(--usg-idle-bd)}",
			".usg_tariffDot{width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}",
			".usg_costSplit{align-items:center;flex-wrap:wrap;gap:6px;font-size:10.5px;line-height:16px;font-variant-numeric:tabular-nums;display:flex}",
			".usg_detailSplit{align-items:center;flex-wrap:wrap;gap:6px;margin:4px 0 8px;font-size:10.5px;line-height:16px;font-variant-numeric:tabular-nums;display:flex}",
			".usg_costPill{background:var(--usg-chip-bg);border-radius:7px;align-items:center;gap:5px;padding:2px 7px;color:var(--dsw-alias-label-secondary);display:inline-flex}",
			".usg_costPill b{color:var(--dsw-alias-label-primary);font-weight:600}",
			".usg_costPill[data-tariff=idle] .usg_costPillDot{background:var(--usg-idle-fg)}",
			".usg_costPill[data-tariff=peak] .usg_costPillDot{background:var(--usg-peak-fg)}",
			".usg_costPillDot{width:5px;height:5px;border-radius:50%;flex:none}",
			".usg_costNote{color:var(--dsw-alias-label-tertiary);font-size:9.5px;line-height:14px;margin-left:auto}",
			".usg_heat{overflow-x:auto}",
			".usg_heatHeader{justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;display:flex}",
			".usg_heatHeader .usg_sectionTitle{flex:none;margin:0}",
			".usg_monthNav{align-items:center;gap:1px;display:flex}",
			".usg_navButton{cursor:pointer;width:22px;height:22px;color:var(--dsw-alias-label-secondary);background:0 0;border:none;border-radius:6px;justify-content:center;align-items:center;padding:0;display:inline-flex}",
			".usg_navButton:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}",
			".usg_navButton:disabled{color:var(--dsw-alias-label-caption);cursor:default}",
			".usg_monthTitle{color:var(--dsw-alias-label-primary);min-width:76px;font-size:11.5px;font-weight:500;line-height:22px;text-align:center;white-space:nowrap;font-variant-numeric:tabular-nums}",
			".usg_todayButton{cursor:pointer;color:var(--dsw-alias-label-secondary);background:0 0;border:none;border-radius:6px;padding:0 5px;font-size:10.5px;line-height:22px}",
			".usg_todayButton:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}",
			".usg_monthGrid{flex-direction:column;gap:2px;width:100%;display:flex}",
			".usg_weekHeader{grid-template-columns:repeat(7,1fr);gap:2px;display:grid}",
			".usg_weekLabel{color:var(--dsw-alias-label-tertiary);font-size:9.5px;line-height:13px;text-align:center}",
			".usg_heatRow{grid-template-columns:repeat(7,1fr);gap:2px;display:grid}",
			".usg_cell{height:22px;min-width:0;width:100%;border-radius:6px;background:var(--usg-cellEmpty);border:0;padding:0;cursor:pointer;justify-content:center;align-items:center;font-family:inherit;color:var(--dsw-alias-label-tertiary);display:flex}",
			".usg_cell[data-on]{color:var(--dsw-alias-label-primary);font-weight:600}",
			"body[data-ds-dark-theme] .usg_cell[data-on]{color:rgba(255,255,255,.94)}",
			".usg_cell[data-strong]{color:#fff}",
			".usg_cell:hover{background:var(--dsw-alias-interactive-bg-hover);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l3)}",
			".usg_cellToday{box-shadow:inset 0 0 0 1.5px var(--usg-blue)}",
			".usg_cellToday:hover{box-shadow:inset 0 0 0 1.5px var(--usg-blue)}",
			".usg_cellSelected{box-shadow:inset 0 0 0 2px var(--dsw-alias-label-primary)}",
			".usg_cellSelected:hover{box-shadow:inset 0 0 0 2px var(--dsw-alias-label-primary)}",
			".usg_cellDay{font-size:10.5px;font-weight:inherit;line-height:1;font-variant-numeric:tabular-nums;pointer-events:none}",
			".usg_emptyCell{height:22px;min-width:0;width:100%;border-radius:6px}",
			".usg_legend{color:var(--dsw-alias-label-tertiary);align-items:center;gap:3px;margin-top:4px;font-size:9.5px;line-height:12px;display:flex}",
			".usg_legendSwatch{width:8px;height:8px;border-radius:2px;background:var(--usg-track)}",
			".usg_days{flex-direction:column;display:flex}",
			".usg_day{width:100%;min-height:21px;grid-template-columns:66px 1fr 36px 44px 54px;align-items:center;gap:7px;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);background:0 0;padding:2px 0;font:inherit;text-align:left;cursor:pointer;display:grid}",
			".usg_day:last-child{border-bottom:0}",
			".usg_day:hover{background:var(--dsw-alias-interactive-bg-hover);border-radius:5px}",
			".usg_dayDate{color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:16px;white-space:nowrap;font-variant-numeric:tabular-nums}",
			".usg_dayTokens{color:var(--dsw-alias-label-primary);font-size:10.5px;line-height:16px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}",
			".usg_dayHit{color:var(--dsw-alias-label-tertiary);font-size:9.5px;line-height:16px;text-align:right;font-variant-numeric:tabular-nums}",
			".usg_dayCost{color:var(--dsw-alias-label-secondary);font-size:9.5px;line-height:16px;text-align:right;font-variant-numeric:tabular-nums}",
			".usg_dayTrack{box-sizing:border-box;height:4px;background:var(--usg-track);border-radius:2px;overflow:hidden}",
			".usg_dayBar{height:100%;background:var(--usg-blue);border-radius:2px;opacity:.9;display:block}",
			".usg_detailHeader{align-items:center;gap:8px;display:flex}",
			".usg_back{cursor:pointer;width:24px;height:24px;color:var(--dsw-alias-label-secondary);background:0 0;border:none;border-radius:6px;flex:none;justify-content:center;align-items:center;padding:0;display:inline-flex}",
			".usg_back:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}",
			".usg_detailDate{color:var(--dsw-alias-label-primary);font-size:12.5px;font-weight:600;line-height:19px}",
			".usg_detailHit{color:var(--dsw-alias-label-tertiary);margin-left:auto;font-size:10px;line-height:19px;font-variant-numeric:tabular-nums}",
			".usg_detailSummary{color:var(--dsw-alias-label-secondary);margin:6px 0;font-size:10.5px;line-height:16px;font-variant-numeric:tabular-nums}",
			".usg_modelRow{border:1px solid var(--dsw-alias-border-l1);background:var(--usg-card-bg);border-radius:10px;margin-bottom:7px;padding:7px 9px;flex-direction:column;gap:3px;display:flex}",
			".usg_modelRow:last-child{margin-bottom:0}",
			".usg_modelHead{align-items:center;gap:8px;display:flex}",
			".usg_modelName{color:var(--dsw-alias-label-primary);min-width:0;flex:1;font-size:11px;font-weight:500;line-height:17px;text-overflow:ellipsis;white-space:nowrap;overflow:hidden}",
			".usg_modelTokens{color:var(--dsw-alias-label-primary);flex:none;font-size:11px;line-height:17px;font-variant-numeric:tabular-nums}",
			".usg_modelHit{color:var(--dsw-alias-label-tertiary);flex:none;width:52px;font-size:10px;line-height:17px;text-align:right;font-variant-numeric:tabular-nums}",
			".usg_modelBarTrack{background:var(--usg-track);border-radius:2px;height:4px;overflow:hidden}",
			".usg_modelBar{background:var(--usg-blue);border-radius:2px;height:4px}",
			".usg_modelMeta{color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:15px;font-variant-numeric:tabular-nums}",
			".usg_tabs{flex:none;background:var(--usg-chip-bg);border-radius:8px;align-items:center;gap:2px;padding:2px;display:flex}",
			".usg_tab{border:0;background:0 0;color:var(--dsw-alias-label-tertiary);cursor:pointer;font:inherit;font-size:10.5px;line-height:16px;padding:2px 8px;border-radius:6px;white-space:nowrap}",
			".usg_tab[data-active]{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:0 0 0 1px var(--dsw-alias-border-l2)}",
			".usg_projSummary{justify-content:space-between;align-items:baseline;gap:8px;margin:10px 0 2px;display:flex}",
			".usg_projSummaryLabel{color:var(--dsw-alias-label-tertiary);font-size:10.5px;line-height:15px}",
			".usg_projSummaryCost{color:var(--dsw-alias-label-primary);margin-left:auto;font-size:19px;font-weight:650;line-height:25px;letter-spacing:-.01em;font-variant-numeric:tabular-nums}",
			".usg_projSummaryTokens{color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:15px;font-variant-numeric:tabular-nums}",
			".usg_projSummaryMeta{color:var(--dsw-alias-label-tertiary);flex-wrap:wrap;align-items:center;gap:4px 6px;margin:0 0 6px;font-size:9.5px;line-height:14px;display:flex}",
			".usg_srcChip{color:var(--dsw-alias-label-secondary);background:var(--usg-chip-bg);border-radius:999px;align-items:center;gap:4px;padding:1px 7px;font-size:9.5px;line-height:14px;display:inline-flex}",
			".usg_srcChip[data-state=stale]{color:var(--usg-peak-fg);background:var(--usg-peak-bg)}",
			".usg_srcChip[data-state=expired]{color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-interactive-bg-hover-danger)}",
			".usg_projList{flex-direction:column;gap:6px;display:flex}",
			".usg_projRow{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l1);background:var(--usg-card-bg);border-radius:10px;flex-direction:column;gap:3px;padding:7px 9px;font:inherit;text-align:left;cursor:pointer;display:flex}",
			".usg_projRow:hover{background:var(--dsw-alias-interactive-bg-hover)}",
			".usg_projTop{align-items:baseline;gap:8px;display:flex}",
			".usg_projName{color:var(--dsw-alias-label-primary);min-width:0;text-overflow:ellipsis;white-space:nowrap;flex:1;font-size:12px;font-weight:600;line-height:17px;overflow:hidden}",
			".usg_projCost{color:var(--dsw-alias-label-primary);flex:none;font-size:12.5px;font-weight:600;line-height:17px;font-variant-numeric:tabular-nums}",
			".usg_projMeta{color:var(--dsw-alias-label-tertiary);align-items:center;gap:6px;font-size:9.5px;line-height:14px;font-variant-numeric:tabular-nums;display:flex;flex-wrap:wrap}",
			".usg_projExt{color:var(--usg-blue);background:color-mix(in srgb,var(--usg-blue) 14%,transparent);border-radius:999px;padding:0 6px;font-size:9px;line-height:14px}",
			".usg_projBar{height:4px;background:var(--usg-track);border-radius:2px;align-items:stretch;margin-top:1px;display:flex;overflow:hidden}",
			".usg_projBarPeak{background:var(--usg-peak-fg);border-radius:2px 0 0 2px;min-width:0}",
			".usg_projBarIdle{background:var(--usg-idle-fg);border-radius:0 2px 2px 0;min-width:0}",
			".usg_projBarNeutral{background:var(--dsw-alias-label-tertiary);opacity:.45;border-radius:2px;min-width:0}",
			".usg_srcRow{border-bottom:1px solid var(--dsw-alias-border-l1);align-items:center;gap:6px;padding:5px 0;font-size:10px;line-height:15px;display:flex}",
			".usg_srcRow:last-child{border-bottom:0}",
			".usg_srcRow[data-invalid] .usg_srcName{color:var(--dsw-alias-state-error-primary)}",
			".usg_srcAge[data-state=invalid]{color:var(--dsw-alias-state-error-primary)}",
			".usg_srcChip[data-state=invalid]{color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-interactive-bg-hover-danger)}",
			".usg_srcName{color:var(--dsw-alias-label-primary);flex:none;font-weight:600;font-size:10.5px}",
			".usg_srcMeta{color:var(--dsw-alias-label-tertiary);min-width:0;text-overflow:ellipsis;white-space:nowrap;flex:1;font-variant-numeric:tabular-nums;overflow:hidden}",
			".usg_srcAge{color:var(--dsw-alias-label-secondary);flex:none;font-variant-numeric:tabular-nums}",
			".usg_srcAge[data-state=stale]{color:var(--usg-peak-fg)}",
			".usg_srcAge[data-state=expired]{color:var(--dsw-alias-state-error-primary)}",
			".usg_srcWarn{color:var(--usg-peak-fg);background:var(--usg-peak-bg);border-radius:999px;flex:none;padding:0 6px;font-size:9px;line-height:14px;cursor:help}",
			".usg_detailSources{border:1px solid var(--dsw-alias-border-l1);background:var(--usg-card-bg);border-radius:10px;flex-direction:column;gap:0;margin:6px 0 2px;padding:1px 9px;display:flex}",
			".usg_seriesRow{grid-template-columns:62px 1fr 46px 52px;align-items:center;gap:7px;border-bottom:1px solid var(--dsw-alias-border-l1);padding:3px 0;font-variant-numeric:tabular-nums;display:grid}",
			".usg_seriesRow:last-child{border-bottom:0}",
			".usg_seriesDate{color:var(--dsw-alias-label-secondary);font-size:10px;line-height:15px;white-space:nowrap}",
			".usg_seriesTokens{color:var(--dsw-alias-label-primary);font-size:10px;line-height:15px;text-align:right;white-space:nowrap}",
			".usg_seriesCost{color:var(--dsw-alias-label-secondary);font-size:9.5px;line-height:15px;text-align:right}",
			".usg_seriesBar{height:4px;background:var(--usg-track);border-radius:2px;display:flex;overflow:hidden}",
			".usg_seriesPeak{background:var(--usg-peak-fg);min-width:0}",
			// Accounts reuse the Token-usage stat card: same box, same padding, same
			// type scale. One card per account, two per row, so a long name wraps the
			// number instead of pushing it out of the panel.
			".usg_connGrid{grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;gap:7px;display:grid}",
			".usg_connCard{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1);background:var(--usg-card-bg);border-radius:10px;min-width:0;flex-direction:column;gap:1px;padding:5px 9px 6px;display:flex}",
			".usg_connCard[data-emphasis=current]{border-color:color-mix(in srgb,#2563eb 45%,var(--dsw-alias-border-l1))}",
			".usg_connCard[data-emphasis=low]{opacity:.55}",
			".usg_connCard[data-emphasis=low]:hover{opacity:.85}",
			".usg_connName{color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;font-size:9.5px;line-height:14px;overflow:hidden}",
			".usg_connValue{align-items:baseline;gap:4px;display:flex}",
			".usg_connRemaining{color:var(--dsw-alias-label-primary);font-size:14.5px;font-weight:600;line-height:20px;font-variant-numeric:tabular-nums;letter-spacing:-.01em;white-space:nowrap}",
			".usg_connCard[data-emphasis=low] .usg_connRemaining{color:var(--dsw-alias-label-secondary)}",
			".usg_connUnit{color:var(--dsw-alias-label-tertiary);flex:none;font-size:9.5px;line-height:14px}",
			".usg_connFoot{justify-content:space-between;align-items:center;gap:4px;display:flex}",
			".usg_connState{color:var(--usg-peak-fg);background:var(--usg-peak-bg);border-radius:999px;min-width:0;text-overflow:ellipsis;white-space:nowrap;padding:0 6px;font-size:9px;line-height:14px;font-variant-numeric:tabular-nums;overflow:hidden}",
			".usg_connState[data-tone=bad]{color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-interactive-bg-hover-danger)}",
			".usg_connState[data-tone=warn]{color:var(--usg-peak-fg);background:var(--usg-peak-bg)}",
			".usg_connCard[data-rate-limited] .usg_connRemaining{color:var(--usg-peak-fg)}",
			".usg_connState[data-tone=current]{color:var(--usg-blue);background:color-mix(in srgb,var(--usg-blue) 14%,transparent)}",
			".usg_connSwitch{color:var(--dsw-alias-label-secondary);cursor:pointer;background:var(--usg-chip-bg);border:1px solid var(--dsw-alias-border-l1);border-radius:6px;flex:none;padding:0 6px;font-family:inherit;font-size:9.5px;line-height:15px;white-space:nowrap}",
			".usg_connSwitch:hover:enabled{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-tertiary)}",
			".usg_connSwitch:disabled{opacity:.45;cursor:default}",
			".usg_seriesIdle{background:var(--usg-idle-fg);min-width:0}",
			"[class*=\"footerActions\"]{flex-direction:column}"
		].join("");
		// A blank line inside the sheet means a rule lost its trailing comma, which
		// silently drops every rule after it. Fail loudly instead of shipping it.
		if (/}\s*\n\s*\n/.test(css) || !css.endsWith("}")) throw new Error("usage-stats: malformed stylesheet");
		const tagId = "dsh-usage-stats/UsageStats.module.css";
		// The tag may survive a hot reload with an older stylesheet, which is how a
		// rule edit silently stops applying. Replacing a stale tag keeps the DOM
		// honest instead of trusting whoever inserted it first.
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId) + "]";
			const existing = document.querySelector(selector);
			if (existing === null || existing.textContent !== css) {
				const tag = document.createElement("style");
				tag.dataset.plugin = "dsh-usage-stats";
				tag.dataset.pluginCss = tagId;
				tag.textContent = css;
				if (existing === null) document.head.appendChild(tag);
				else existing.replaceWith(tag);
			}
		}
		const S = {
			layer: "usg_layer",
			rail: "usg_rail",
			footerButtons: "usg_footerButtons",
			badge: "usg_badge",
			badgeLabel: "usg_badgeLabel",
			badgeCount: "usg_badgeCount",
			panel: "usg_panel",
			header: "usg_header",
			headerLeft: "usg_headerLeft",
			titleCol: "usg_titleCol",
			titleMeta: "usg_titleMeta",
			tabs: "usg_tabs",
			tab: "usg_tab",
			title: "usg_title",
			headerActions: "usg_headerActions",
			iconButton: "usg_iconButton",
			body: "usg_body",
			section: "usg_section",
			sectionTitle: "usg_sectionTitle",
			sectionRow: "usg_sectionRow",
			sectionMeta: "usg_sectionMeta",
			note: "usg_note",
			error: "usg_error",
			retry: "usg_retry",
			providerRow: "usg_providerRow",
			providerSelect: "usg_providerSelect",
			accountGrid: "usg_accountGrid",
			accountCard: "usg_accountCard",
			accountHead: "usg_accountHead",
			accountMark: "usg_accountMark",
			accountIdentity: "usg_accountIdentity",
			accountName: "usg_accountName",
			accountPlan: "usg_accountPlan",
			accountStatus: "usg_accountStatus",
			quotaList: "usg_quotaList",
			quotaRow: "usg_quotaRow",
			quotaMeta: "usg_quotaMeta",
			quotaLabel: "usg_quotaLabel",
			quotaValue: "usg_quotaValue",
			quotaReset: "usg_quotaReset",
			quotaTrack: "usg_quotaTrack",
			quotaFill: "usg_quotaFill",
			quotaEmpty: "usg_quotaEmpty",
			balanceCard: "usg_balanceCard",
			balanceMain: "usg_balanceMain",
			balanceAmount: "usg_balanceAmount",
			balanceStatus: "usg_balanceStatus",
			balanceOk: "usg_balanceOk",
			balanceBad: "usg_balanceBad",
			balanceRows: "usg_balanceRows",
			balanceRow: "usg_balanceRow",
			statsRow: "usg_statsRow",
			stat: "usg_stat",
			statValue: "usg_statValue",
			statLabel: "usg_statLabel",
			hitInline: "usg_hitInline",
			costCard: "usg_costCard",
			costTop: "usg_costTop",
			costValue: "usg_costValue",
			costLabel: "usg_costLabel",
			tariffChip: "usg_tariffChip",
			tariffDot: "usg_tariffDot",
			costSplit: "usg_costSplit",
			costPill: "usg_costPill",
			detailSplit: "usg_detailSplit",
			projSummary: "usg_projSummary",
			projSummaryLabel: "usg_projSummaryLabel",
			projSummaryCost: "usg_projSummaryCost",
			projSummaryTokens: "usg_projSummaryTokens",
			projSummaryMeta: "usg_projSummaryMeta",
			srcChip: "usg_srcChip",
			projList: "usg_projList",
			projRow: "usg_projRow",
			projTop: "usg_projTop",
			projName: "usg_projName",
			projCost: "usg_projCost",
			projMeta: "usg_projMeta",
			projExt: "usg_projExt",
			projBar: "usg_projBar",
			projBarPeak: "usg_projBarPeak",
			projBarIdle: "usg_projBarIdle",
			projBarNeutral: "usg_projBarNeutral",
			srcRow: "usg_srcRow",
			srcName: "usg_srcName",
			srcMeta: "usg_srcMeta",
			srcAge: "usg_srcAge",
			srcWarn: "usg_srcWarn",
			detailSources: "usg_detailSources",
			seriesRow: "usg_seriesRow",
			seriesDate: "usg_seriesDate",
			seriesTokens: "usg_seriesTokens",
			seriesCost: "usg_seriesCost",
			seriesBar: "usg_seriesBar",
			seriesPeak: "usg_seriesPeak",
			seriesIdle: "usg_seriesIdle",
			connGrid: "usg_connGrid",
			connCard: "usg_connCard",
			connName: "usg_connName",
			connValue: "usg_connValue",
			connRemaining: "usg_connRemaining",
			connUnit: "usg_connUnit",
			connFoot: "usg_connFoot",
			connState: "usg_connState",
			connSwitch: "usg_connSwitch",
			costPillDot: "usg_costPillDot",
			costNote: "usg_costNote",
			heat: "usg_heat",
			heatHeader: "usg_heatHeader",
			monthNav: "usg_monthNav",
			navButton: "usg_navButton",
			monthTitle: "usg_monthTitle",
			todayButton: "usg_todayButton",
			monthGrid: "usg_monthGrid",
			weekHeader: "usg_weekHeader",
			weekLabel: "usg_weekLabel",
			heatRow: "usg_heatRow",
			cell: "usg_cell",
			cellSelected: "usg_cellSelected",
			cellToday: "usg_cellToday",
			cellDay: "usg_cellDay",
			emptyCell: "usg_emptyCell",
			legend: "usg_legend",
			legendSwatch: "usg_legendSwatch",
			days: "usg_days",
			day: "usg_day",
			dayDate: "usg_dayDate",
			dayTokens: "usg_dayTokens",
			dayHit: "usg_dayHit",
			dayCost: "usg_dayCost",
			dayTrack: "usg_dayTrack",
			dayBar: "usg_dayBar",
			detailHeader: "usg_detailHeader",
			back: "usg_back",
			detailDate: "usg_detailDate",
			detailHit: "usg_detailHit",
			detailSummary: "usg_detailSummary",
			modelRow: "usg_modelRow",
			modelHead: "usg_modelHead",
			modelName: "usg_modelName",
			modelTokens: "usg_modelTokens",
			modelHit: "usg_modelHit",
			modelBarTrack: "usg_modelBarTrack",
			modelBar: "usg_modelBar",
			modelMeta: "usg_modelMeta"
		};
		//#endregion

		//#region helpers
		/** Local `YYYY-MM-DD` for a Date. */
		function dayKeyOf(date) {
			const month = String(date.getMonth() + 1).padStart(2, "0");
			const day = String(date.getDate()).padStart(2, "0");
			return `${date.getFullYear()}-${month}-${day}`;
		}

		/** Today's local `YYYY-MM-DD`. */
		function todayKey() {
			return dayKeyOf(new Date());
		}

		/** Current month key `YYYY-MM`. */
		function currentMonthKey() {
			const now = new Date();
			return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
		}

		/** Shift a `YYYY-MM` key by a signed month delta. */
		function shiftMonth(key, delta) {
			const [year, month] = key.split("-").map(Number);
			const date = new Date(year, month - 1 + delta, 1);
			return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
		}

		/** Localized `YYYY-MM` → e.g. "2026年8月" / "Aug 2026". */
		function monthLabelOf(key, translate) {
			const [year, month] = key.split("-").map(Number);
			return translate("month.year", { year, month: monthName(month - 1, translate) });
		}

		/** Group thousands. */
		function fmt(n) {
			return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
		}

		/** Compact form: 1234 → "1.2k". */
		function fmtCompact(n) {
			if (n < 1000) return String(n);
			if (n < 1000000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)}k`;
			return `${(n / 1000000).toFixed(1)}m`;
		}

		/** Hit-rate display: one decimal, null/undefined → "—". */
		function fmtHit(hitRate) {
			if (hitRate === null || hitRate === void 0) return "—";
			const numeric = Number(hitRate);
			if (!Number.isFinite(numeric)) return `${hitRate}%`;
			return `${(Math.round(numeric * 10) / 10).toFixed(1)}%`;
		}

		/** Currency-aware amount: `¥ 36.44` / `$ 12.00` (Intl, fallback keeps the raw value). */
		function fmtCurrency(amount, currency) {
			if (amount === void 0 || amount === null) return "—";
			const numeric = Number(amount);
			if (!Number.isFinite(numeric)) return "—";
			try {
				return new Intl.NumberFormat(undefined, { style: "currency", currency: currency ?? "CNY" }).format(numeric);
			} catch {
				return `${currency ?? "CNY"} ${amount}`;
			}
		}

		/**
		 * Cost-aware amount: two decimals, four below ¥0.01 so a light day does
		 * not collapse to "¥0.00" — the estimate is the point of the panel.
		 */
		function fmtCost(amount, currency) {
			if (amount === void 0 || amount === null) return "—";
			const numeric = Number(amount);
			if (!Number.isFinite(numeric)) return "—";
			const digits = numeric > 0 && numeric < 0.01 ? 4 : 2;
			try {
				return new Intl.NumberFormat(undefined, {
					style: "currency",
					currency: currency ?? "CNY",
					minimumFractionDigits: digits,
					maximumFractionDigits: digits
				}).format(numeric);
			} catch {
				return `${currency ?? "CNY"} ${numeric.toFixed(digits)}`;
			}
		}

		/**
		 * Per-request staleness guard: each `start()` bumps a private counter and
		 * only the most recent start may `isCurrent()`. Usage and balance each
		 * hold their OWN loader, so the two never invalidate each other (the
		 * shared-counter race that dropped the first usage response).
		 */
		function createLoader() {
			let current = 0;
			return {
				start: () => ++current,
				isCurrent: (id) => id === current
			};
		}

		/**
		 * Normalize server-provided account metadata for the single selector.
		 * Adapter/mode selection belongs to the server registry, never UI guesses.
		 */
		function buildProviderChoices(providers) {
			return Array.isArray(providers) ? providers.map((provider) => ({
				...provider,
				accountMode: provider.accountMode ?? "balance"
			})) : [];
		}

		/** Locale-safe template interpolation: `t("key", {a})` replaces `{a}`. */
		function interpolate(template, params) {
			if (params === void 0) return template;
			return template.replace(/\{(\w+)\}/g, (match, key) => (Object.hasOwn(params, key) ? String(params[key]) : match));
		}

		async function fetchJson(path) {
			const response = await fetch(path, { headers: { accept: "application/json" } });
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const payload = await response.json();
			if (payload === null || typeof payload !== "object") throw new Error("unexpected response");
			return payload;
		}

		/**
		 * Build one month's calendar heatmap: weeks as rows (Mon-first), only
		 * the month's own days, padded with null placeholders. Cell tokens come
		 * from the day map; `max` is the month's largest daily total, used for
		 * the absolute log-scale color mapping.
		 * @param dayMap - date key → day entry map.
		 * @param year - calendar year.
		 * @param month - zero-based month.
		 * @returns `{ weeks, max }`.
		 */
		function buildMonthHeatmap(dayMap, year, month) {
			const first = new Date(year, month, 1);
			const daysInMonth = new Date(year, month + 1, 0).getDate();
			const lead = (first.getDay() + 6) % 7; // Monday = 0
			const weeks = [];
			let max = 0;
			for (let w = 0; w * 7 < lead + daysInMonth; w += 1) {
				const week = [];
				for (let d = 0; d < 7; d += 1) {
					const dayNum = w * 7 + d - lead + 1;
					if (dayNum < 1 || dayNum > daysInMonth) {
						week.push(null);
						continue;
					}
					const date = new Date(year, month, dayNum);
					const key = dayKeyOf(date);
					const entry = dayMap.get(key);
					const tokens = entry?.tokens ?? 0;
					week.push({ key, day: dayNum, tokens, hitRate: entry?.cacheHitRate ?? null });
					if (tokens > max) max = tokens;
				}
				weeks.push(week);
			}
			return { weeks, max };
		}

		/**
		 * Calendar cell tint: continuous square-root mapping against the
		 * month's max (more tokens → deeper blue, no banding). The tint is a
		 * single `color-mix` against the theme-aware `--usg-blue`; the text
		 * color is decided by CSS `[data-on]` / `[data-strong]` rules so light
		 * and dark themes each keep readable contrast. Zero tokens = the quiet
		 * `--usg-cellEmpty` background, no accent.
		 */
		function cellColor(tokens, max) {
			if (tokens <= 0) return { background: null, on: false, strong: false };
			const ratio = max > 0 ? Math.sqrt(tokens / max) : 1;
			const alpha = Math.min(1, 0.2 + 0.8 * ratio);
			return {
				background: `color-mix(in srgb, var(--usg-blue) ${Math.round(alpha * 100)}%, transparent)`,
				on: true,
				strong: alpha >= 0.82
			};
		}
		//#endregion

		//#region project view
		/** Human age label for an external source. */
		function sourceAgeLabel(ageMs, translate) {
			if (ageMs === null || ageMs === void 0) return "";
			if (ageMs < 60000) return translate("time.justNow");
			if (ageMs < 3600000) return translate("time.minutesAgo", { count: Math.max(1, Math.round(ageMs / 60000)) });
			if (ageMs < 86400000) return translate("time.hoursAgo", { count: Math.max(1, Math.round(ageMs / 3600000)) });
			return translate("time.daysAgo", { count: Math.max(1, Math.round(ageMs / 86400000)) });
		}

		/** Peak share percentage of a window, or null when the split is unknown. */
		function peakShareOf(window) {
			if (window === null || window === void 0 || window.splitKnown !== true || !(window.tokens > 0)) return null;
			return Math.max(0, Math.min(100, Math.round((window.peakTokens / window.tokens) * 100)));
		}

		/** Freshness chip for one external source file. */
		function SourceChip({ source, translate }) {
			const state = source.expired === true ? "expired" : source.stale === true ? "stale" : "ok";
			return react_jsx_runtime.jsxs("span", {
				className: S.srcChip,
				"data-state": state,
				title: source.file,
				children: [
					source.platformDisplayName !== null && source.platformDisplayName !== void 0 && source.platformDisplayName !== "" ? source.platformDisplayName : source.platform,
					" · ",
					sourceAgeLabel(source.ageMs, translate)
				]
			}, source.id);
		}

		/** One project row in the project list. */
		function ProjectRow({ project, translate, currency, onSelect }) {
			// The row headline is the project's ALL-TIME spend; this month is the
			// secondary figure in the meta line, and the bar stays month-scoped so
			// the peak/idle label and the bar always describe the same window.
			const total = project.total !== null && project.total !== void 0 ? project.total : project.month;
			const monthShare = peakShareOf(project.month);
			const externalCount = Array.isArray(project.sources) ? project.sources.length : 0;
			const unpriced = total.unpricedTokens ?? 0;
			return react_jsx_runtime.jsxs("button", {
				type: "button",
				className: S.projRow,
				title: project.path !== "" ? project.path : project.title,
				onClick: () => onSelect(project.key),
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.projTop,
						children: [
							react_jsx_runtime.jsx("span", { className: S.projName, children: project.title }),
							react_jsx_runtime.jsx("span", {
								className: S.projCost,
								title: unpriced > 0 ? translate("projects.partialCost") : void 0,
								children: `${unpriced > 0 ? "≈" : ""}${fmtCost(total.cost, currency)}`
							})
						]
					}),
					react_jsx_runtime.jsxs("div", {
						className: S.projMeta,
						children: [
							react_jsx_runtime.jsx("span", { children: `${fmt(total.tokens)} tokens` }),
							react_jsx_runtime.jsx("span", { children: translate("projects.monthCost", { cost: fmtCost(project.month.cost, currency) }) }),
							monthShare !== null && react_jsx_runtime.jsx("span", { children: translate("projects.peakShare", { percent: monthShare }) }),
							project.hasExternal && react_jsx_runtime.jsx("span", { className: S.projExt, children: translate("projects.externalBadge", { count: externalCount }) })
						]
					}),
					react_jsx_runtime.jsx("div", {
						className: S.projBar,
						children: monthShare === null
							? react_jsx_runtime.jsx("span", { className: S.projBarNeutral, style: { width: "100%" } })
							: [
								react_jsx_runtime.jsx("span", { className: S.projBarPeak, style: { width: `${monthShare}%` } }, "peak"),
								react_jsx_runtime.jsx("span", { className: S.projBarIdle, style: { width: `${100 - monthShare}%` } }, "idle")
							]
					})
				]
			}, project.key);
		}

		/** The 「项目」 list: this month's native + external spend per project. */
		function ProjectsView({ data, error, translate, currency, onRetry, onSelect }) {
			if (error !== null) {
				return react_jsx_runtime.jsxs("div", {
					className: S.error,
					style: { margin: "10px 0" },
					children: [
						react_jsx_runtime.jsx("span", { children: translate("projects.error", { message: error }) }),
						react_jsx_runtime.jsx("button", { type: "button", className: S.retry, onClick: onRetry, children: translate("action.retry") })
					]
				});
			}
			if (data === null) return react_jsx_runtime.jsx("p", { className: S.note, style: { marginTop: "10px" }, children: translate("projects.loading") });
			const month = data.totals !== null && data.totals !== void 0 ? data.totals.month : { tokens: 0, cost: 0 };
			const today = data.totals !== null && data.totals !== void 0 && data.totals.today !== void 0 ? data.totals.today : { tokens: 0, cost: 0 };
			const allSources = Array.isArray(data.sources) ? data.sources : [];
			const externalSources = allSources.filter((source) => typeof source.platform === "string" && source.platform !== "" && source.status !== "invalid");
			const sourceUsable = (source) => typeof source.platform === "string" && source.platform !== "" && source.status !== "invalid";
			const projects = Array.isArray(data.projects) ? data.projects : [];
			// Sum per-project all-time totals client-side so the headline works with
			// both this and older snapshots of the projects payload.
			const allTime = projects.reduce((sum, project) => {
				const total = project.total !== null && project.total !== void 0 ? project.total : project.month;
				sum.tokens += total.tokens ?? 0;
				sum.cost += total.cost ?? 0;
				sum.unpricedTokens += total.unpricedTokens ?? 0;
				if ((total.tokens ?? 0) > 0 && total.costKnown === false) sum.costKnown = false;
				return sum;
			}, { tokens: 0, cost: 0, unpricedTokens: 0, costKnown: true });
			return react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.projSummary,
						children: [
							react_jsx_runtime.jsx("span", { className: S.projSummaryLabel, children: translate("projects.totalAll") }),
							react_jsx_runtime.jsx("span", {
								className: S.projSummaryCost,
								title: allTime.unpricedTokens > 0 ? translate("projects.partialCost") : void 0,
								children: `${allTime.unpricedTokens > 0 ? "≈" : ""}${fmtCost(allTime.cost, currency)}`
							}),
							react_jsx_runtime.jsx("span", { className: S.projSummaryTokens, children: `${fmt(allTime.tokens)} tokens` })
						]
					}),
					react_jsx_runtime.jsxs("div", {
						className: S.projSummaryMeta,
						children: [
							react_jsx_runtime.jsx("span", {
								children: translate("projects.summaryMeta", {
									projects: projects.length,
									month: fmtCost(month.cost, currency),
									today: fmtCost(today.cost, currency)
								})
							}),
							externalSources.length === 0
								? react_jsx_runtime.jsx("span", {
									style: allSources.length > 0 ? { color: "var(--dsw-alias-state-error-primary)" } : void 0,
									children: allSources.length > 0 ? translate("projects.noValidExternal", { count: allSources.length }) : translate("projects.noExternal")
								})
								: externalSources.map((source) => react_jsx_runtime.jsx(SourceChip, { source, translate }, source.id))
						]
					}),
					react_jsx_runtime.jsxs("div", {
						className: S.projList,
						children: projects.length === 0
							? react_jsx_runtime.jsx("p", { className: S.note, children: translate("projects.noProjects") })
							: projects.map((project) => react_jsx_runtime.jsx(ProjectRow, {
								project,
								translate,
								currency,
								onSelect
							}, project.key))
					}),
					allSources.length > 0 && react_jsx_runtime.jsxs("section", {
						className: S.section,
						children: [
							react_jsx_runtime.jsxs("div", {
								className: S.sectionRow,
								children: [
									react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("projects.sources") }),
									react_jsx_runtime.jsxs("span", {
										className: S.sectionMeta,
										title: Array.isArray(data.warnings) && data.warnings.length > 0 ? data.warnings.map((warning) => warning.message).join("\n") : "",
										children: [
											translate("projects.sourceCount", { count: allSources.length }),
											Array.isArray(data.warnings) && data.warnings.length > 0 ? ` · ${translate("projects.scanWarnings", { count: data.warnings.length })}` : ""
										]
									})
								]
							}),
							allSources.map((source) => {
								const usable = sourceUsable(source);
								const name = usable
									? (source.platformDisplayName !== null && source.platformDisplayName !== void 0 && source.platformDisplayName !== "" ? source.platformDisplayName : source.platform)
									: String(source.file ?? "?").split("/").pop();
								return react_jsx_runtime.jsxs("div", {
									className: S.srcRow,
									"data-invalid": usable ? void 0 : true,
									children: [
										react_jsx_runtime.jsx("span", { className: S.srcName, children: name }),
										react_jsx_runtime.jsx("span", {
											className: S.srcMeta,
											title: usable ? source.file : (source.error ?? source.file),
											children: usable
												? translate("projects.sourceMeta", {
													records: source.recordCount,
													cost: fmtCost(source.cost, source.currency)
												})
												: translate("projects.sourceInvalid")
										}),
										usable && source.warningCount > 0 && react_jsx_runtime.jsx("span", {
											className: S.srcWarn,
											title: Array.isArray(source.warnings) ? source.warnings.map((warning) => warning.message).join("\n") : "",
											children: translate("projects.warnings", { count: source.warningCount })
										}),
										react_jsx_runtime.jsx("span", {
											className: S.srcAge,
											"data-state": usable ? (source.expired === true ? "expired" : source.stale === true ? "stale" : "ok") : "invalid",
											children: usable ? sourceAgeLabel(source.ageMs, translate) : "—"
										})
									]
								}, source.id);
							})
						]
					})
				]
			});
		}

		/** One project's month breakdown: layers, freshness and a 14-day series. */
		function ProjectDetail({ project, allSources: sourceList, translate, currency, onBack }) {
			const monthShare = peakShareOf(project.month);
			const total = project.total !== null && project.total !== void 0 ? project.total : project.month;
			const totalUnpriced = total.unpricedTokens ?? 0;
			const monthSources = Array.isArray(project.sources) ? project.sources : [];
			const series = Array.isArray(project.series) ? project.series : [];
			const nativeTokens = project.native.allTimeTokens ?? total.nativeTokens ?? 0;
			const nativeCost = project.native.allTimeCost;
			// All-time external totals come from the source files themselves (each
			// source reports its own file-wide tokens/cost), so a month-scoped
			// breakdown is never mistaken for the lifetime figure.
			const externalAll = (Array.isArray(sourceList) ? sourceList : [])
				.filter((source) => source.projectPath === project.path && typeof source.platform === "string" && source.platform !== "" && source.status !== "invalid")
				.reduce((sum, source) => {
					sum.tokens += source.tokens ?? 0;
					sum.cost += source.cost ?? 0;
					if (source.costKnown === true) sum.costKnown = true;
					return sum;
				}, { tokens: 0, cost: 0, costKnown: false });
			const externalTokens = externalAll.tokens > 0 || externalAll.costKnown ? externalAll.tokens : (total.externalTokens ?? 0);
			const externalCost = externalAll.costKnown ? externalAll.cost : (total.externalCost ?? 0);
			return react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.detailHeader,
						children: [
							react_jsx_runtime.jsx("button", {
								type: "button",
								className: S.back,
								"aria-label": translate("usage.back"),
								onClick: onBack,
								children: react_jsx_runtime.jsx(primitives.IconChevronLeftOutlineRegular, { size: 14 })
							}),
							react_jsx_runtime.jsx("span", { className: S.detailDate, children: project.title }),
							react_jsx_runtime.jsx("span", {
								className: S.detailHit,
								title: project.path,
								children: translate("projects.totalCost", { cost: `${totalUnpriced > 0 ? "≈" : ""}${fmtCost(total.cost, currency)}` })
							})
						]
					}),
					react_jsx_runtime.jsx("p", {
						className: S.detailSummary,
						children: translate("projects.detailAllSummary", {
							tokens: fmt(total.tokens),
							month: fmtCost(project.month.cost, currency),
							peak: monthShare === null ? "—" : String(monthShare)
						})
					}),
					react_jsx_runtime.jsxs("div", {
						className: S.detailSources,
						children: [
							react_jsx_runtime.jsxs("div", {
								className: S.srcRow,
								children: [
									react_jsx_runtime.jsx("span", { className: S.srcName, children: translate("projects.nativeSource") }),
									react_jsx_runtime.jsx("span", {
										className: S.srcMeta,
										children: translate("projects.allTimeMeta", {
											tokens: fmt(nativeTokens),
											cost: nativeCost !== null && nativeCost !== void 0 ? fmtCost(nativeCost, currency) : translate("projects.unpriced")
										})
									}),
									react_jsx_runtime.jsx("span", { className: S.srcAge, children: translate("projects.nativeTag") })
								]
							}),
							externalTokens > 0 && react_jsx_runtime.jsxs("div", {
								className: S.srcRow,
								children: [
									react_jsx_runtime.jsx("span", { className: S.srcName, children: translate("projects.externalTotal") }),
									react_jsx_runtime.jsx("span", {
										className: S.srcMeta,
										children: translate("projects.allTimeMeta", {
											tokens: fmt(externalTokens),
											cost: externalAll.costKnown ? fmtCost(externalCost, currency) : translate("projects.unpriced")
										})
									}),
									react_jsx_runtime.jsx("span", { className: S.srcAge, children: translate("projects.externalTag") })
								]
							}),
							monthSources.map((source) => react_jsx_runtime.jsxs("div", {
								className: S.srcRow,
								children: [
									react_jsx_runtime.jsx("span", { className: S.srcName, children: source.displayName ?? source.platform }),
									react_jsx_runtime.jsx("span", {
										className: S.srcMeta,
										children: translate("projects.monthSourceMeta", {
											records: source.recordCount,
											cost: source.costKnown ? fmtCost(source.cost, currency) : translate("projects.unpriced")
										})
									}),
									Array.isArray(source.warnings) && source.warnings.length > 0 && react_jsx_runtime.jsx("span", {
										className: S.srcWarn,
										title: source.warnings.map((warning) => warning.message).join("\n"),
										children: translate("projects.warnings", { count: source.warnings.length })
									}),
									react_jsx_runtime.jsx("span", {
										className: S.srcAge,
										"data-state": source.stale === true || source.expired === true ? "stale" : "ok",
										children: sourceAgeLabel(source.latestComputedAt === null || source.latestComputedAt === void 0 ? null : Date.now() - source.latestComputedAt, translate)
									})
								]
							}, source.platform))
						]
					}),
					react_jsx_runtime.jsxs("section", {
						className: S.section,
						children: [
							react_jsx_runtime.jsx("div", {
								className: S.sectionRow,
								children: [
									react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("usage.recent") }),
									react_jsx_runtime.jsx("span", { className: S.sectionMeta, children: translate("projects.days", { count: series.length }) })
								]
							}),
							react_jsx_runtime.jsx("div", {
								className: S.days,
								children: series.length === 0
									? react_jsx_runtime.jsx("p", { className: S.note, children: translate("projects.noDays") })
									: series.map((day) => {
										const total = (day.peakTokens ?? 0) + (day.idleTokens ?? 0);
										const dayShare = total > 0 ? Math.round(((day.peakTokens ?? 0) / total) * 100) : null;
										return react_jsx_runtime.jsxs("div", {
											className: S.seriesRow,
											children: [
												react_jsx_runtime.jsx("span", { className: S.seriesDate, children: dayLabel(day.date, translate) }),
												react_jsx_runtime.jsx("span", { className: S.seriesTokens, children: fmt(day.tokens) }),
												react_jsx_runtime.jsx("span", { className: S.seriesCost, children: fmtCost(day.cost, currency) }),
												react_jsx_runtime.jsx("span", {
													className: S.seriesBar,
													children: dayShare === null
														? react_jsx_runtime.jsx("span", { className: S.projBarNeutral, style: { width: "100%" } })
														: [
															react_jsx_runtime.jsx("span", { className: S.seriesPeak, style: { width: `${dayShare}%` } }, "peak"),
															react_jsx_runtime.jsx("span", { className: S.seriesIdle, style: { width: `${100 - dayShare}%` } }, "idle")
														]
												})
											]
										}, day.date);
									})
							})
						]
					})
				]
			});
		}
		//#endregion

		//#region UsageStatsPanel
		/**
		 * Sidebar footer action: badge + floating panel with balance and usage.
		 * @param props - `wide` from the sidebar shell, `t` bound by the slot runtime.
		 */
		function UsageStatsPanel({ wide, t }) {
			const translate = (key, params) => interpolate(t !== void 0 ? t(key) : key, params);
			const [open, setOpen] = react.useState(false);
			const [usage, setUsage] = react.useState(null);
			const [usageError, setUsageError] = react.useState(null);
			const [selectedDay, setSelectedDay] = react.useState(null);
			const [view, setView] = react.useState("overview");
			const [projects, setProjects] = react.useState(null);
			const [projectsError, setProjectsError] = react.useState(null);
			const [selectedProject, setSelectedProject] = react.useState(null);
			const [viewMonth, setViewMonth] = react.useState(() => currentMonthKey());
			const [providers, setProviders] = react.useState([]);
			const [providersLoaded, setProvidersLoaded] = react.useState(false);
			const [selectedProvider, setSelectedProvider] = react.useState(null);
			const [account, setAccount] = react.useState(null);
			const [accountLoading, setAccountLoading] = react.useState(false);
			const [accountError, setAccountError] = react.useState(null);
			// Connected CodeBuddy / Trae accounts are served by their own endpoint:
			// they are a roster, not the single "current provider" card above.
			const [connected, setConnected] = react.useState(null);
			const [connectedLoading, setConnectedLoading] = react.useState(false);
			const [connectedError, setConnectedError] = react.useState(null);
			const [switchingId, setSwitchingId] = react.useState(null);
			const [switchError, setSwitchError] = react.useState(null);
			const [refreshedAt, setRefreshedAt] = react.useState(null);
			const mountedRef = react.useRef(true);
			const usageLoaderRef = react.useRef(null);
			const accountLoaderRef = react.useRef(null);
			const connectedLoaderRef = react.useRef(null);
			if (connectedLoaderRef.current === null) connectedLoaderRef.current = createLoader();
			if (usageLoaderRef.current === null) usageLoaderRef.current = createLoader();
			if (accountLoaderRef.current === null) accountLoaderRef.current = createLoader();
			const projectsLoaderRef = react.useRef(null);
			if (projectsLoaderRef.current === null) projectsLoaderRef.current = createLoader();
			const providerChoices = react.useMemo(() => buildProviderChoices(providers), [providers]);
			const selectedProviderInfo = providerChoices.find((provider) => provider.id === selectedProvider) ?? null;

			const loadUsage = react.useCallback(() => {
				const seq = usageLoaderRef.current.start();
				setUsageError(null);
				fetchJson("/api/usage-stats/usage").then((payload) => {
					if (!mountedRef.current || !usageLoaderRef.current.isCurrent(seq)) return;
					if (payload.ok !== true) {
						setUsageError(payload.message ?? "usage aggregation failed");
						return;
					}
					setUsage(payload);
					setRefreshedAt(Date.now());
				}).catch((error) => {
					if (!mountedRef.current || !usageLoaderRef.current.isCurrent(seq)) return;
					setUsageError(error instanceof Error ? error.message : String(error));
				});
			}, []);

			const loadProjects = react.useCallback(() => {
				const seq = projectsLoaderRef.current.start();
				setProjectsError(null);
				fetchJson("/api/usage-stats/projects").then((payload) => {
					if (!mountedRef.current || !projectsLoaderRef.current.isCurrent(seq)) return;
					if (payload.ok !== true) {
						setProjectsError(payload.message ?? "project aggregation failed");
						return;
					}
					setProjects(payload);
				}).catch((error) => {
					if (!mountedRef.current || !projectsLoaderRef.current.isCurrent(seq)) return;
					setProjectsError(error instanceof Error ? error.message : String(error));
				});
			}, []);

			const loadProviders = react.useCallback(() => {
				fetchJson("/api/usage-stats/providers").then((payload) => {
					if (!mountedRef.current) return;
					if (payload.ok !== true) {
						setProvidersLoaded(true);
						return;
					}
					const list = Array.isArray(payload.providers) ? payload.providers : [];
					setProviders(list);
					setProvidersLoaded(true);
				}).catch(() => { setProvidersLoaded(true); });
			}, []);

			const loadConnected = react.useCallback((force = false) => {
				const seq = connectedLoaderRef.current.start();
				setConnectedLoading(true);
				setConnectedError(null);
				const probeModel = "deepseek-v4.1-flash";
				// `probe=1` makes the server ask each funded account for one token,
				// which is how a model cooldown and its reset become visible.
				const query = force
					? `?refresh=1&probe=1&model=${encodeURIComponent(probeModel)}`
					: "";
				fetchJson(`/api/usage-stats/accounts${query}`).then((payload) => {
					if (!mountedRef.current || !connectedLoaderRef.current.isCurrent(seq)) return;
					if (payload.ok !== true) {
						setConnectedError(payload.message ?? "connected accounts failed");
						return;
					}
					setConnected(payload);
				}).catch((error) => {
					if (!mountedRef.current || !connectedLoaderRef.current.isCurrent(seq)) return;
					setConnectedError(error instanceof Error ? error.message : String(error));
				}).finally(() => {
					if (mountedRef.current && connectedLoaderRef.current.isCurrent(seq)) setConnectedLoading(false);
				});
			}, []);

			/**
			 * Make one CodeBuddy account active. The host writes the account store
			 * (the same document the provider reads on every request), so a switch
			 * takes effect for the next turn of this session and every other one.
			 */
			const switchAccount = react.useCallback((account) => {
				if (account === null || account.kind !== "codebuddy") return;
				setSwitchingId(account.id);
				setSwitchError(null);
				fetch("/api/usage-stats/switch-account", {
					method: "POST",
					headers: { "content-type": "application/json", accept: "application/json" },
					body: JSON.stringify({ id: account.id })
				}).then(async (response) => {
					const payload = await response.json().catch(() => null);
					if (!response.ok || payload?.ok !== true) throw new Error(payload?.message ?? `HTTP ${response.status}`);
					if (mountedRef.current) loadConnected(true);
				}).catch((error) => {
					if (mountedRef.current) setSwitchError(error instanceof Error ? error.message : String(error));
				}).finally(() => {
					if (mountedRef.current) setSwitchingId(null);
				});
			}, [loadConnected]);

			const loadAccount = react.useCallback((providerId, force = false) => {
				const seq = accountLoaderRef.current.start();
				setAccountLoading(true);
				setAccountError(null);
				const target = providerId;
				if (target === null) {
					setAccountLoading(false);
					setAccountError("no providers");
					return;
				}
				const query = `?provider=${encodeURIComponent(target)}${force ? "&refresh=1" : ""}`;
				fetchJson(`/api/usage-stats/account${query}`).then((payload) => {
					if (!mountedRef.current || !accountLoaderRef.current.isCurrent(seq)) return;
					if (payload.ok !== true) {
						setAccountError(payload.message ?? "account fetch failed");
						return;
					}
					setAccount(payload.account);
					setRefreshedAt(payload.account?.fetchedAt ?? Date.now());
				}).catch((error) => {
					if (!mountedRef.current || !accountLoaderRef.current.isCurrent(seq)) return;
					setAccountError(error instanceof Error ? error.message : String(error));
				}).finally(() => {
					if (mountedRef.current && accountLoaderRef.current.isCurrent(seq)) setAccountLoading(false);
				});
			}, []);

			react.useEffect(() => {
				mountedRef.current = true;
				return () => {
					mountedRef.current = false;
				};
			}, []);

			// Keep exactly one valid provider selected across independent provider
			// and subscription responses. DeepSeek remains the initial preference.
			react.useEffect(() => {
				if (!providersLoaded || providerChoices.length === 0) return;
				setSelectedProvider((current) => {
					if (current !== null && providerChoices.some((provider) => provider.id === current)) return current;
					return providerChoices.find((provider) => provider.id === "deepseek-official" && provider.configured)?.id
						?? providerChoices.find((provider) => provider.id === "deepseek")?.id
						?? providerChoices.find((provider) => provider.configured)?.id
						?? providerChoices[0].id;
				});
			}, [providerChoices, providersLoaded]);

			react.useEffect(() => {
				loadUsage();
				loadProviders();
				const usageTimer = window.setInterval(loadUsage, 60000);
				const providerTimer = window.setInterval(loadProviders, 300000);
				return () => {
					window.clearInterval(usageTimer);
					window.clearInterval(providerTimer);
				};
			}, [loadUsage, loadProviders]);

			// Project usage is only fetched while the panel is open; external files
			// are re-scanned by the server on every request, so the 60 s poll is the
			// visible freshness bound (an external exporter should run ≤ every 15 min).
			react.useEffect(() => {
				if (!open) return void 0;
				loadProjects();
				const timer = window.setInterval(loadProjects, 60000);
				return () => window.clearInterval(timer);
			}, [open, view, loadProjects]);

			// The connected roster costs four upstream billing calls per CodeBuddy
			// account, so the server caches it for a minute and the panel only polls
			// while it is open.
			react.useEffect(() => {
				if (!open) return void 0;
				loadConnected(false);
				const timer = window.setInterval(() => loadConnected(false), 120000);
				return () => window.clearInterval(timer);
			}, [open, loadConnected]);

			// Fetch exactly the selected account. The server refreshes all providers
			// in the background; this request normally reads its five-minute cache.
			react.useEffect(() => {
				if (selectedProvider === null) return;
				loadAccount(selectedProvider, true);
				const timer = window.setInterval(() => loadAccount(selectedProvider, true), 60000);
				return () => {
					window.clearInterval(timer);
				};
			}, [selectedProvider, loadAccount]);

			const dayMap = react.useMemo(() => {
				const map = new Map();
				if (usage !== null && Array.isArray(usage.days)) {
					for (const day of usage.days) map.set(day.date, day);
				}
				return map;
			}, [usage]);

			// Drop a stale selection when refreshed data no longer has that day.
			react.useEffect(() => {
				if (selectedDay !== null && !dayMap.has(selectedDay)) setSelectedDay(null);
			}, [dayMap, selectedDay]);

			// Never browse past the current month.
			react.useEffect(() => {
				const current = currentMonthKey();
				if (viewMonth > current) setViewMonth(current);
			}, [viewMonth]);

			const heat = react.useMemo(() => {
				// viewMonth is `YYYY-MM` with a 1-based month; the builder wants 0-based.
				const [year, monthOneBased] = viewMonth.split("-").map(Number);
				return buildMonthHeatmap(dayMap, year, monthOneBased - 1);
			}, [dayMap, viewMonth]);

			const stats = react.useMemo(() => {
				if (usage === null || !Array.isArray(usage.days)) return null;
				const today = todayKey();
				const month = today.slice(0, 7);
				let todayEntry = null;
				let dayTokens = 0;
				let monthTokens = 0;
				let total = usage.total?.tokens ?? 0;
				for (const day of usage.days) {
					if (day.date === today) {
						dayTokens = day.tokens ?? 0;
						todayEntry = day;
					}
					if (day.date.startsWith(month)) monthTokens += day.tokens ?? 0;
				}
				// The server prices each model's peak/idle buckets from the
				// DeepSeek price list; the panel never re-derives a flat rate.
				return {
					dayTokens,
					monthTokens,
					total,
					todayHit: todayEntry?.cacheHitRate ?? null,
					dayCost: todayEntry === null ? 0 : todayEntry.cost ?? null,
					dayCostIdle: todayEntry === null ? 0 : todayEntry.costIdle ?? null,
					dayCostPeak: todayEntry === null ? 0 : todayEntry.costPeak ?? null,
					unpricedTokens: todayEntry?.unpricedTokens ?? 0,
					currency: usage.currency ?? "CNY",
					tariffNow: usage.tariffNow ?? null
				};
			}, [usage]);

			const recent = react.useMemo(() => {
				// Last 14 CALENDAR days (not "last 14 recorded days"): days without
				// usage inside the window are omitted from the list.
				if (usage === null || !Array.isArray(usage.days)) return [];
				const cutoff = new Date();
				cutoff.setDate(cutoff.getDate() - 13);
				const cutoffKey = dayKeyOf(cutoff);
				return usage.days.filter((day) => day.date >= cutoffKey && day.date <= todayKey()).reverse();
			}, [usage]);

			const selectedEntry = selectedDay !== null ? dayMap.get(selectedDay) ?? null : null;
			const accountBalance = account !== null && (account.status === "ok" || account.stale === true) ? account.balance?.remaining : null;
			const accountCurrency = account !== null && account.balance?.currency ? account.balance.currency : "CNY";
			// Cost is DeepSeek-CNY even when the selected balance is another
			// currency, so it formats with its own currency from the payload.
			const dayCost = stats === null ? null : stats.dayCost;
			const badgeCount = accountBalance === null && dayCost === null ? null : [
				accountBalance === null ? null : `余额 ${fmtCurrency(accountBalance, accountCurrency)}`,
				dayCost === null ? null : `今日 ${fmtCost(dayCost, stats?.currency ?? "CNY")}`
			].filter(Boolean).join("\n");

			const selectedProjectData = projects !== null && Array.isArray(projects.projects) && selectedProject !== null
				? projects.projects.find((project) => project.key === selectedProject) ?? null
				: null;

			const retry = () => {
				loadUsage();
				loadProviders();
				loadProjects();
				loadConnected(true);
				if (selectedProvider !== null) loadAccount(selectedProvider, true);
			};

			const updatedLabel = refreshedAt === null ? "" : translate("panel.updatedAt", {
				time: new Date(refreshedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })
			});

			return react_jsx_runtime.jsxs("div", {
				className: wide ? S.layer : `${S.layer} ${S.rail}`,
				children: [
					open && react_jsx_runtime.jsxs("section", {
						className: S.panel,
						"data-usage-stats-panel": true,
						"aria-label": translate("panel.title"),
						children: [
							react_jsx_runtime.jsxs("header", {
								className: S.header,
								children: [
									react_jsx_runtime.jsxs("div", {
										className: S.headerLeft,
										children: [
											react_jsx_runtime.jsx(primitives.IconDataOutlineRegular, { size: 16 }),
											react_jsx_runtime.jsxs("div", {
												className: S.titleCol,
												children: [
													react_jsx_runtime.jsx("span", { className: S.title, children: translate("panel.title") }),
													updatedLabel !== "" && react_jsx_runtime.jsx("span", { className: S.titleMeta, children: updatedLabel })
												]
											})
										]
									}),
									react_jsx_runtime.jsxs("div", {
										className: S.tabs,
										children: [
											react_jsx_runtime.jsx("button", {
												type: "button",
												className: S.tab,
												"data-active": view === "overview" || void 0,
												onClick: () => { setView("overview"); setSelectedProject(null); },
												children: translate("view.overview")
											}),
											react_jsx_runtime.jsx("button", {
												type: "button",
												className: S.tab,
												"data-active": view === "projects" || void 0,
												onClick: () => { setView("projects"); setSelectedDay(null); },
												children: translate("view.projects")
											})
										]
									}),
									react_jsx_runtime.jsxs("div", {
										className: S.headerActions,
										children: [
											react_jsx_runtime.jsx(primitives.Tooltip, {
												label: translate("action.refresh"),
												side: "bottom",
												delayMs: 500,
												children: react_jsx_runtime.jsx("button", {
													type: "button",
													className: S.iconButton,
													"aria-label": translate("action.refresh"),
													onClick: retry,
													children: react_jsx_runtime.jsx(primitives.IconRefreshOutlineRegular, { size: 14 })
												})
											}),
											react_jsx_runtime.jsx(primitives.Tooltip, {
												label: translate("action.close"),
												side: "bottom",
												delayMs: 500,
												children: react_jsx_runtime.jsx("button", {
													type: "button",
													className: S.iconButton,
													"aria-label": translate("action.close"),
													onClick: () => setOpen(false),
													children: react_jsx_runtime.jsx(primitives.IconCloseOutlineRegular, { size: 14 })
												})
											})
										]
									})
								]
							}),
							react_jsx_runtime.jsxs("div", {
								className: S.body,
								children: [
									selectedEntry !== null ? react_jsx_runtime.jsx(DayDetail, {
										day: selectedEntry,
										translate,
										currency: usage?.currency ?? "CNY",
										onBack: () => setSelectedDay(null)
									}) : view === "projects" ? (selectedProjectData !== null ? react_jsx_runtime.jsx(ProjectDetail, {
										project: selectedProjectData,
										allSources: Array.isArray(projects?.sources) ? projects.sources : [],
										translate,
										currency: projects?.currency ?? "CNY",
										onBack: () => setSelectedProject(null)
									}) : react_jsx_runtime.jsx(ProjectsView, {
										data: projects,
										error: projectsError,
										translate,
										currency: projects?.currency ?? "CNY",
										onRetry: loadProjects,
										onSelect: (key) => setSelectedProject(key)
									})) : react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
										children: [
											react_jsx_runtime.jsx(ProviderPicker, {
												providers: providerChoices,
												selectedProvider,
												onSelect: (id) => setSelectedProvider(id),
												translate
											}),
											selectedProviderInfo === null ? react_jsx_runtime.jsx("p", { className: S.note, children: translate("account.loading") }) : react_jsx_runtime.jsx("div", {
												className: S.accountGrid,
											children: react_jsx_runtime.jsx(ProviderAccountCard, {
												provider: selectedProviderInfo,
												account: account?.id === selectedProvider ? account : null,
												accountLoading,
												accountError,
												translate,
												onRetry: () => loadAccount(selectedProvider, true)
												}, selectedProviderInfo.id)
											}),
											react_jsx_runtime.jsx(ConnectedAccounts, {
												data: connected,
												loading: connectedLoading,
												error: connectedError,
												translate,
												onRetry: () => loadConnected(true),
												onSwitch: switchAccount,
												switchingId,
												accountError: switchError
											}),
											stats === null && usageError === null ? react_jsx_runtime.jsx("p", { className: S.note, children: translate("usage.loading") }) : null,
											usageError !== null ? react_jsx_runtime.jsxs("div", {
												className: S.error,
												children: [
													react_jsx_runtime.jsx("span", { children: translate("usage.error", { message: usageError }) }),
													react_jsx_runtime.jsx("button", {
														type: "button",
														className: S.retry,
														onClick: loadUsage,
														children: translate("action.retry")
													})
												]
											}) : null,
											stats !== null && react_jsx_runtime.jsxs("section", {
												className: S.section,
												children: [
													react_jsx_runtime.jsxs("div", {
														className: S.sectionRow,
														children: [
															react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("usage.title") }),
															react_jsx_runtime.jsxs("span", {
																className: S.hitInline,
																children: [
																	translate("usage.hit.today"),
																	": ",
																	react_jsx_runtime.jsx("b", { children: fmtHit(stats.todayHit) })
																]
															})
														]
													}),
													react_jsx_runtime.jsxs("div", {
														className: S.statsRow,
														children: [
															react_jsx_runtime.jsx("div", { className: S.stat, children: [react_jsx_runtime.jsx("span", { className: S.statValue, children: fmt(stats.dayTokens) }), react_jsx_runtime.jsx("span", { className: S.statLabel, children: translate("usage.today") })] }),
															react_jsx_runtime.jsx("div", { className: S.stat, children: [react_jsx_runtime.jsx("span", { className: S.statValue, children: fmt(stats.monthTokens) }), react_jsx_runtime.jsx("span", { className: S.statLabel, children: translate("usage.month") })] }),
															react_jsx_runtime.jsx("div", { className: S.stat, children: [react_jsx_runtime.jsx("span", { className: S.statValue, children: fmt(stats.total) }), react_jsx_runtime.jsx("span", { className: S.statLabel, children: translate("usage.total") })] })
														]
													}),
													react_jsx_runtime.jsx(CostCard, { stats, translate })
												]
											}),
											usage !== null && usageError === null && react_jsx_runtime.jsxs("section", {
												className: S.section,
												children: [
													react_jsx_runtime.jsxs("div", {
														className: S.heatHeader,
														children: [
															react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("usage.heatmap") }),
															react_jsx_runtime.jsxs("div", {
																className: S.monthNav,
																children: [
																	react_jsx_runtime.jsx("button", {
																		type: "button",
																		className: S.navButton,
																		"aria-label": translate("action.prevMonth"),
																		onClick: () => setViewMonth((month) => shiftMonth(month, -1)),
																		children: react_jsx_runtime.jsx(primitives.IconChevronLeftOutlineRegular, { size: 12 })
																	}),
																	react_jsx_runtime.jsx("span", { className: S.monthTitle, children: monthLabelOf(viewMonth, translate) }),
																	react_jsx_runtime.jsx("button", {
																		type: "button",
																		className: S.navButton,
																		"aria-label": translate("action.nextMonth"),
																		disabled: viewMonth >= currentMonthKey(),
																		onClick: () => setViewMonth((month) => shiftMonth(month, 1)),
																		children: react_jsx_runtime.jsx(primitives.IconChevronRightOutlineRegular, { size: 12 })
																	}),
																	viewMonth !== currentMonthKey() && react_jsx_runtime.jsx("button", {
																		type: "button",
																		className: S.todayButton,
																		onClick: () => setViewMonth(currentMonthKey()),
																		children: translate("action.today")
																	})
																]
															})
														]
													}),
													react_jsx_runtime.jsx(MonthHeatmap, {
														heat,
														translate,
														selectedKey: selectedDay,
														onSelect: setSelectedDay
													})
												]
											}),
											recent.length > 0 && react_jsx_runtime.jsxs("section", {
												className: S.section,
												children: [
													react_jsx_runtime.jsxs("div", {
														className: S.sectionRow,
														children: [
															react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("usage.recent") }),
															react_jsx_runtime.jsx("span", { className: S.sectionMeta, children: translate("usage.recent.count", { count: recent.length }) })
														]
													}),
													react_jsx_runtime.jsx("div", {
														className: S.days,
														children: recent.map((day) => {
															const maxRecent = Math.max(...recent.map((d) => d.tokens ?? 0), 1);
															const currency = usage?.currency ?? "CNY";
															const width = Math.max(4, Math.round(100 * (day.tokens ?? 0) / maxRecent));
															return react_jsx_runtime.jsxs("button", {
																type: "button",
																className: S.day,
																title: `${day.date} · ${fmt(day.tokens ?? 0)} tokens · ${translate("usage.cost.day")} ${fmtCost(day.cost, currency)} · ${translate("usage.hitRate")} ${fmtHit(day.cacheHitRate)}`,
																onClick: () => setSelectedDay(day.date),
																children: [
																	react_jsx_runtime.jsx("span", { className: S.dayDate, children: dayLabel(day.date, translate) }),
																	react_jsx_runtime.jsx("span", { className: S.dayTokens, children: fmt(day.tokens ?? 0) }),
																	react_jsx_runtime.jsx("span", { className: S.dayHit, children: fmtHit(day.cacheHitRate) }),
																	react_jsx_runtime.jsx("span", { className: S.dayCost, children: day.cost === null || day.cost === void 0 ? "" : fmtCost(day.cost, currency) }),
																	react_jsx_runtime.jsx("span", {
																		className: S.dayTrack,
																		children: react_jsx_runtime.jsx("span", { className: S.dayBar, style: { width: `${width}%` } })
																	})
																]
															}, day.date);
														})
													})
												]
											}),
										]
									})
								]
							})
						]
					}),
					react_jsx_runtime.jsx("div", {
						className: S.footerButtons,
						children: react_jsx_runtime.jsxs("button", {
							type: "button",
							className: S.badge,
							"data-usage-stats-badge": true,
							"aria-label": translate("panel.badge"),
							"aria-expanded": open,
							onClick: () => setOpen((value) => !value),
							children: [
								react_jsx_runtime.jsx(primitives.IconDataOutlineRegular, { size: wide ? 14 : 18 }),
								wide && react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
									children: [
										react_jsx_runtime.jsx("span", { className: S.badgeLabel, children: translate("panel.badge") }),
										badgeCount !== null && react_jsx_runtime.jsx("span", { className: S.badgeCount, children: badgeCount })
									]
								})
							]
						})
					})
				]
			});
		}

		function providerMark(provider) {
			const known = {
				"deepseek-official": "DS",
				deepseek: "DS",
				"opencode-go": "GO",
				openrouter: "OR",
				moonshotai: "K",
				"moonshotai-cn": "K",
				kimi: "K",
				"kimi-coding": "K",
				zai: "Z",
				"zai-coding-cn": "Z"
			};
			return known[provider.id] ?? String(provider.displayName ?? provider.id).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase();
		}

		/** Balance-mode body rendered inside the shared provider account frame. */
		function BalanceContent({ balance, state, message, translate, onRetry }) {
			if (state === "loading" || balance === null && state === "ok") return react_jsx_runtime.jsx("p", { className: S.quotaEmpty, children: translate("balance.loading") });
			if (state === "unsupported") return react_jsx_runtime.jsx("p", { className: S.quotaEmpty, children: translate("balance.unsupported") });
			if (state === "no-credential") return react_jsx_runtime.jsx("p", { className: S.quotaEmpty, children: translate("balance.noCredential", { ref: message ?? "" }) });
			if (state === "error") return react_jsx_runtime.jsxs("div", {
				className: S.error,
				children: [
					react_jsx_runtime.jsx("span", { children: translate("balance.error", { message: message ?? "" }) }),
					react_jsx_runtime.jsx("button", { type: "button", className: S.retry, onClick: onRetry, children: translate("action.retry") })
				]
			});
			return react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.balanceMain,
						children: [
							react_jsx_runtime.jsx("span", { className: S.balanceAmount, children: balance.unlimited ? "∞" : fmtCurrency(balance.remaining, balance.currency) }),
							react_jsx_runtime.jsx("span", { className: S.accountPlan, children: translate("balance.remaining") })
						]
					}),
					react_jsx_runtime.jsx("div", {
						className: S.balanceRows,
						children: [
							{ value: balance.used, label: translate("balance.used") },
							{ value: balance.total, label: translate("balance.total") },
							{ value: balance.breakdown?.toppedUp, label: translate("balance.toppedUp") },
							{ value: balance.breakdown?.granted, label: translate("balance.granted") }
						].filter((row) => row.value !== null && row.value !== void 0).map((row, index) => react_jsx_runtime.jsxs("div", {
							className: S.balanceRow,
							children: [
								react_jsx_runtime.jsx("span", { children: row.label }),
								react_jsx_runtime.jsx("span", { children: fmtCurrency(row.value, balance.currency) })
							]
						}, `${row.label}-${index}`))
					})
				]
			});
		}

		/**
		 * Account section header: title on the left, provider switch inlined on
		 * the right. One row instead of a title row plus a separate picker row.
		 */
		function ProviderPicker({ providers, selectedProvider, onSelect, translate }) {
			return react_jsx_runtime.jsxs("div", {
				className: S.providerRow,
				children: [
					react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("account.title") }),
					providers.length === 0 ? null : react_jsx_runtime.jsx("select", {
						className: S.providerSelect,
						value: selectedProvider ?? "",
						"aria-label": translate("account.provider"),
						onChange: (event) => onSelect(event.target.value),
						children: providers.map((provider) => react_jsx_runtime.jsx("option", {
							value: provider.id,
							children: provider.displayName
						}, provider.id))
					})
				]
			});
		}

		function subscriptionStatusLabel(status, translate) {
			if (status === "ok") return translate("subscription.status.ok");
			if (status === "not-configured") return translate("subscription.status.notConfigured");
			if (status === "unauthorized") return translate("subscription.status.unauthorized");
			if (status === "rate-limited") return translate("subscription.status.rateLimited");
			if (status === "invalid-response") return translate("account.status.invalidResponse");
			if (status === "unsupported") return translate("account.status.unsupported");
			return translate("subscription.status.unavailable");
		}

		function quotaLabel(kind, translate) {
			if (kind === "session") return translate("subscription.window.session");
			if (kind === "daily") return translate("subscription.window.daily");
			if (kind === "weekly") return translate("subscription.window.weekly");
			if (kind === "monthly") return translate("subscription.window.monthly");
			if (kind === "quota") return translate("subscription.window.quota");
			if (kind === "billing") return translate("subscription.window.mcp");
			return kind;
		}

		function resetLabel(resetsAt, translate) {
			if (typeof resetsAt !== "string") return "";
			const date = new Date(resetsAt);
			if (Number.isNaN(date.getTime())) return "";
			return translate("subscription.resets", {
				time: date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
			});
		}

		/** Percentage-window body rendered inside the shared provider account frame. */
		function SubscriptionContent({ provider, translate }) {
			const windows = Array.isArray(provider.windows) ? provider.windows : [];
			const status = typeof provider.status === "string" ? provider.status : "unavailable";
			const emptyMessage = status === "not-configured"
				? translate("subscription.notConfigured", { refs: Array.isArray(provider.missingCredentials) ? provider.missingCredentials.join(" + ") : "" })
				: status === "unauthorized" ? translate("subscription.unauthorized")
					: status === "rate-limited" ? translate("subscription.rateLimited")
						: status === "invalid-response" ? translate("account.invalidResponse")
							: status === "unsupported" ? translate("balance.unsupported")
								: translate("subscription.unavailable");
			return (status === "ok" || provider.stale === true) && windows.length > 0 ? react_jsx_runtime.jsx("div", {
						className: S.quotaList,
						children: windows.map((window) => {
							const used = Math.max(0, Math.min(100, Number(window.usedPercent) || 0));
							return react_jsx_runtime.jsxs("div", {
								className: S.quotaRow,
								children: [
									react_jsx_runtime.jsxs("div", {
										className: S.quotaMeta,
										children: [
											react_jsx_runtime.jsx("span", { className: S.quotaLabel, children: quotaLabel(window.kind, translate) }),
											react_jsx_runtime.jsx("span", { className: S.quotaReset, children: resetLabel(window.resetsAt, translate) }),
											react_jsx_runtime.jsx("span", { className: S.quotaValue, children: translate("subscription.used", { value: used.toFixed(used % 1 === 0 ? 0 : 1) }) })
										]
									}),
									react_jsx_runtime.jsx("div", {
										className: S.quotaTrack,
										role: "progressbar",
										"aria-label": quotaLabel(window.kind, translate),
										"aria-valuemin": 0,
										"aria-valuemax": 100,
										"aria-valuenow": used,
										children: react_jsx_runtime.jsx("div", { className: S.quotaFill, style: { width: `${used}%` } })
									})
								]
							}, window.kind);
						})
					}) : react_jsx_runtime.jsx("p", { className: S.quotaEmpty, children: emptyMessage });
		}

		/**
		 * The single account-card interface. Provider identity/colour/status live
		 * in the shared frame; only the inner balance/quota data varies by mode.
		 */
		function ProviderAccountCard({ provider, account, accountLoading, accountError, translate, onRetry }) {
			const mode = account?.mode ?? provider.accountMode ?? "balance";
			const subscriptionMode = mode === "subscription";
			const status = accountLoading && account === null ? "loading" : account?.status ?? "unavailable";
			const statusText = status === "loading" ? translate("account.status.loading")
				: status === "unsupported" ? translate("account.status.unsupported")
					: status === "ok" && !subscriptionMode ? translate("account.status.ok")
						: subscriptionStatusLabel(status, translate);
			const subtitle = account?.plan ?? (subscriptionMode ? translate("subscription.planUnknown") : translate("account.balanceMode"));
			const balanceState = accountLoading && account === null ? "loading"
				: accountError !== null ? "error"
					: status === "not-configured" ? "no-credential"
						: status === "unsupported" ? "unsupported"
							: account?.balance !== null && account?.balance !== void 0 ? "ok" : "error";
			const balanceMessage = accountError ?? account?.missingCredentials?.[0] ?? status;
			return react_jsx_runtime.jsxs("article", {
				className: S.accountCard,
				"data-provider": provider.id,
				"data-account-mode": mode,
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.accountHead,
						children: [
							react_jsx_runtime.jsx("span", { className: S.accountMark, "aria-hidden": true, children: providerMark(provider) }),
							react_jsx_runtime.jsxs("span", {
								className: S.accountIdentity,
								children: [
									react_jsx_runtime.jsx("span", { className: S.accountName, children: provider.displayName }),
									react_jsx_runtime.jsx("span", { className: S.accountPlan, children: subtitle })
								]
							}),
							react_jsx_runtime.jsx("span", { className: S.accountStatus, "data-status": status, children: statusText })
						]
					}),
					subscriptionMode
						? accountError !== null ? react_jsx_runtime.jsxs("div", {
							className: S.error,
							children: [
								react_jsx_runtime.jsx("span", { children: translate("subscription.error", { message: accountError }) }),
								react_jsx_runtime.jsx("button", { type: "button", className: S.retry, onClick: onRetry, children: translate("action.retry") })
							]
						}) : accountLoading && account === null
							? react_jsx_runtime.jsx("p", { className: S.quotaEmpty, children: translate("subscription.loading") })
							: react_jsx_runtime.jsx(SubscriptionContent, { provider: account ?? { status: "unavailable", windows: [] }, translate })
						: react_jsx_runtime.jsx(BalanceContent, { balance: account?.balance ?? null, state: balanceState, message: balanceMessage, translate, onRetry })
				]
			});
		}

		/** Two decimals, the unit both upstream billing APIs report in. */
		function fmtCredits(value) {
			const numeric = Number(value);
			if (!Number.isFinite(numeric)) return "—";
			return numeric >= 1000 ? fmt(Math.round(numeric)) : (Math.round(numeric * 100) / 100).toFixed(2);
		}

		/**
		 * Countdown text for a cooldown that must survive the next poll: `2小时13分`,
		 * `13分05秒`, `05:42`. Returns "" once the window has passed.
		 */
		function cooldownText(ms, translate) {
			if (!(ms > 0)) return "";
			const totalSeconds = Math.ceil(ms / 1000);
			const hours = Math.floor(totalSeconds / 3600);
			const minutes = Math.floor(totalSeconds % 3600 / 60);
			const seconds = totalSeconds % 60;
			if (hours > 0) return translate("connected.cooldownHours", { hours, minutes });
			if (minutes > 0) return translate("connected.cooldownMinutes", { minutes, seconds: String(seconds).padStart(2, "0") });
			return translate("connected.cooldownSeconds", { seconds: String(seconds).padStart(2, "0") });
		}

		/**
		 * `19:09`, or `12-04 09:30` once the moment is not today: a rate limit
		 * that lifts tomorrow must not look like it lifts this evening.
		 */
		function clockOf(ms) {
			if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
			const date = new Date(ms);
			const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
			return dayKeyOf(date) === todayKey() ? time : `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")} ${time}`;
		}

		/** `YYYY-MM-DD` in the viewer's locale, or "" when unknown. */
		function fmtDate(ms) {
			if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
			return dayKeyOf(new Date(ms));
		}

		/**
		 * Remaining credits as the card's single large number: `1424`.
		 *   fmtRemaining: no decimals above 100 (the eye does not need cents)
		 *   fmtRemainingFine: two decimals, used once the balance is small
		 */
		function remainingParts(account) {
			const trae = account.kind === "trae";
			const quota = account.quota ?? null;
			const credits = account.credits ?? null;
			const remaining = trae ? quota === null ? null : quota.balance : credits === null ? null : credits.remaining;
			const granted = trae ? quota === null ? null : quota.total : credits === null ? null : credits.granted;
			const usedPercent = remaining !== null && granted !== null && granted > 0
				? Math.max(0, Math.min(100, Math.round((1 - remaining / granted) * 100)))
				: null;
			return { remaining, granted, usedPercent };
		}

		/**
		 * One account as a stat card: who it is, how many credits are left, and —
		 * when it matters — a cooldown countdown or a switch button.
		 *
		 * Everything else (version, expiry, package count) was noise next to the
		 * two numbers that decide which account to route through.
		 */
		function ConnectedAccountCard({ account, translate, onRetry, onSwitch, switching, now }) {
			const isTrae = account.kind === "trae";
			const { remaining } = remainingParts(account);
			const available = account.status === "ok";
			const depleted = available && remaining !== null && remaining <= 0;
			const coolUntil = typeof account.cooldownUntilMs === "number" ? account.cooldownUntilMs : null;
			const coolMs = coolUntil === null ? 0 : coolUntil - now;
			const cooling = coolMs > 0;
			// Only a CodeBuddy account is switchable from here: the CodeBuddy provider
			// reads its active account from the store this plugin writes. Trae keeps
			// its own pool, which this panel does not manage.
			const canSwitch = account.kind === "codebuddy" && !account.current && available;
			const statusText = !available ? translate("connected.status." + account.status)
				: account.current ? translate("connected.current")
					: depleted ? translate("connected.depleted") : "";
			return react_jsx_runtime.jsxs("div", {
				className: S.connCard,
				"data-kind": account.kind,
				"data-status": account.status,
				"data-emphasis": account.current ? "current" : depleted || !available ? "low" : "normal",
				...(cooling ? { "data-rate-limited": true } : {}),
				title: isTrae ? translate("connected.traeEdition", { edition: String(account.edition ?? "cn").toUpperCase() }) : undefined,
				children: [
					react_jsx_runtime.jsx("span", { className: S.connName, children: account.name }),
					react_jsx_runtime.jsxs("span", {
						className: S.connValue,
						children: [
							react_jsx_runtime.jsx("span", { className: S.connRemaining, children: remaining === null ? "—" : fmtCredits(remaining) }),
							react_jsx_runtime.jsx("span", { className: S.connUnit, children: translate("connected.creditUnit") })
						]
					}),
					react_jsx_runtime.jsxs("span", {
						className: S.connFoot,
						children: [
							cooling
								? react_jsx_runtime.jsx("span", {
									className: S.connState,
									"data-tone": "warn",
									// The moment is the fact; the countdown is the convenience.
									title: account.cooldownMessage || undefined,
									children: account.cooldownExact === true
										? translate("connected.rateLimitedUntil", { time: clockOf(coolUntil), left: cooldownText(coolMs, translate) })
										: translate("connected.rateLimitedFor", { left: cooldownText(coolMs, translate) })
								})
								: statusText === ""
									? react_jsx_runtime.jsx("span", {})
									: react_jsx_runtime.jsx("span", { className: S.connState, "data-tone": account.current ? "current" : depleted ? "bad" : "bad", children: statusText }),
							account.kind !== "codebuddy" || account.current ? null : react_jsx_runtime.jsx("button", {
								type: "button",
								className: S.connSwitch,
								disabled: !canSwitch || switching === true,
								onClick: () => onSwitch(account),
								children: switching === true ? translate("connected.switching") : translate("connected.switch")
							}),
							!available ? react_jsx_runtime.jsx("button", { type: "button", className: S.connSwitch, onClick: onRetry, children: translate("action.retry") }) : null
						]
					})
				]
			});
		}

		/**
		 * CodeBuddy first, then Trae, each sorted by the only ordering that
		 * matters for routing: money left. Exhausted accounts sink to the bottom
		 * and render at low emphasis instead of competing with usable ones.
		 */
		function sortConnected(list) {
			const weight = (account) => {
				if (account.status !== "ok") return 1;
				const { remaining } = remainingParts(account);
				return remaining !== null && remaining > 0 ? 0 : 2;
			};
			const remainingOf = (account) => remainingParts(account).remaining ?? Number.NEGATIVE_INFINITY;
			return [...list].sort((left, right) => {
				const byKind = (left.kind === "trae" ? 1 : 0) - (right.kind === "trae" ? 1 : 0);
				if (byKind !== 0) return byKind;
				const byWeight = weight(left) - weight(right);
				if (byWeight !== 0) return byWeight;
				if (weight(left) === 1) return String(left.name).localeCompare(String(right.name));
				return remainingOf(right) - remainingOf(left);
			});
		}

		/**
		 * The connected roster. Cooldown countdowns tick locally every second, so
		 * the panel never waits on a poll to show time passing.
		 */
		function ConnectedAccounts({ data, loading, error, translate, onRetry, onSwitch, switchingId, accountError }) {
			const [now, setNow] = react.useState(() => Date.now());
			const cooling = data !== null && data !== void 0 && [...(data.codebuddy?.accounts ?? []), ...(data.trae?.accounts ?? [])]
				.some((account) => typeof account.cooldownUntilMs === "number" && account.cooldownUntilMs > now);
			react.useEffect(() => {
				if (!cooling) return void 0;
				const timer = window.setInterval(() => setNow(Date.now()), 1000);
				return () => window.clearInterval(timer);
			}, [cooling]);
			const codebuddy = data === null || data === void 0 ? [] : data.codebuddy?.accounts ?? [];
			const trae = data === null || data === void 0 ? [] : data.trae?.accounts ?? [];
			const accounts = sortConnected([...codebuddy, ...trae]);
			const configured = data !== null && data !== void 0 && (data.codebuddy?.configured === true || data.trae?.configured === true);
			return react_jsx_runtime.jsxs("section", {
				className: S.section,
				"data-connected-accounts": true,
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.sectionRow,
						children: [
							react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("connected.title") }),
							react_jsx_runtime.jsx("span", { className: S.sectionMeta, children: loading && data === null ? translate("connected.loading") : translate("connected.summary", { codebuddy: codebuddy.length, trae: trae.length }) })
						]
					}),
					error !== null ? react_jsx_runtime.jsxs("div", {
						className: S.error,
						children: [
							react_jsx_runtime.jsx("span", { children: translate("connected.error", { message: error }) }),
							react_jsx_runtime.jsx("button", { type: "button", className: S.retry, onClick: onRetry, children: translate("action.retry") })
						]
					}) : null,
					accountError !== null && accountError !== void 0 ? react_jsx_runtime.jsx("div", { className: S.error, children: react_jsx_runtime.jsx("span", { children: translate("connected.switchFailed", { message: accountError }) }) }) : null,
					error === null && data === null ? react_jsx_runtime.jsx("p", { className: S.note, children: translate("connected.loading") }) : null,
					error === null && data !== null && !configured ? react_jsx_runtime.jsx("p", { className: S.note, children: translate("connected.empty") }) : null,
					accounts.length === 0 ? null : react_jsx_runtime.jsx("div", {
						className: S.connGrid,
						children: accounts.map((account) => react_jsx_runtime.jsx(ConnectedAccountCard, {
							account,
							translate,
							onRetry,
							onSwitch,
							switching: switchingId === account.id,
							now
						}, `${account.kind}:${account.id}`))
					})
				]
			});
		}

		/**
		 * One day's per-model breakdown. `day` is the wire day entry carrying
		 * `tokens`, `cacheHitRate`, and `models` (descending by tokens).
		 */
		function DayDetail({ day, translate, currency, onBack }) {
			const models = Array.isArray(day.models) ? day.models : [];
			const totalTokens = day.tokens ?? 0;
			const costText = `${translate("usage.cost.day")} ${fmtCost(day.cost, currency)}`;
			return react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.detailHeader,
						children: [
							react_jsx_runtime.jsx("button", {
								type: "button",
								className: S.back,
								"aria-label": translate("usage.back"),
								onClick: onBack,
								children: react_jsx_runtime.jsx(primitives.IconChevronLeftOutlineRegular, { size: 14 })
							}),
							react_jsx_runtime.jsx("span", { className: S.detailDate, children: dayLabel(day.date, translate) }),
							react_jsx_runtime.jsx("span", { className: S.detailHit, children: `${translate("usage.hitRate")} ${fmtHit(day.cacheHitRate)}` })
						]
					}),
					react_jsx_runtime.jsx("p", {
						className: S.detailSummary,
						children: `${costText} · ${translate("usage.dayTotal")} ${fmt(totalTokens)} · ${translate("usage.input")} ${fmt(day.inputTokens ?? 0)} · ${translate("usage.output")} ${fmt(day.outputTokens ?? 0)} · ${translate("usage.cacheRead")} ${fmt(day.cacheReadTokens ?? 0)}`
					}),
					react_jsx_runtime.jsxs("div", {
						className: S.detailSplit,
						children: [
							react_jsx_runtime.jsxs("span", {
								className: S.costPill,
								"data-tariff": "idle",
								children: [
									react_jsx_runtime.jsx("span", { className: S.costPillDot, "aria-hidden": true }),
									translate("usage.cost.idle"),
									react_jsx_runtime.jsx("b", { children: fmt(day.idleTokens ?? 0) })
								]
							}),
							react_jsx_runtime.jsxs("span", {
								className: S.costPill,
								"data-tariff": "peak",
								children: [
									react_jsx_runtime.jsx("span", { className: S.costPillDot, "aria-hidden": true }),
									translate("usage.cost.peak"),
									react_jsx_runtime.jsx("b", { children: fmt(day.peakTokens ?? 0) })
								]
							})
						]
					}),
					react_jsx_runtime.jsx("div", {
						className: S.days,
						children: models.length === 0 ? react_jsx_runtime.jsx("p", { className: S.note, children: translate("usage.noModels") }) : models.map((model) => {
							const share = totalTokens > 0 ? Math.max(3, Math.round(100 * (model.tokens ?? 0) / totalTokens)) : 0;
							const modelCost = model.cost === null || model.cost === void 0 ? "" : ` · ${translate("usage.cost.day")} ${fmtCost(model.cost, currency)}`;
							return react_jsx_runtime.jsxs("div", {
								className: S.modelRow,
								children: [
									react_jsx_runtime.jsxs("div", {
										className: S.modelHead,
										children: [
											react_jsx_runtime.jsx("span", { className: S.modelName, title: model.model, children: modelLabelOf(model.model, translate) }),
											react_jsx_runtime.jsx("span", { className: S.modelTokens, children: fmt(model.tokens ?? 0) }),
											react_jsx_runtime.jsx("span", { className: S.modelHit, children: fmtHit(model.cacheHitRate) })
										]
									}),
									react_jsx_runtime.jsx("div", {
										className: S.modelBarTrack,
										children: react_jsx_runtime.jsx("div", { className: S.modelBar, style: { width: `${share}%` } })
									}),
									react_jsx_runtime.jsx("div", {
										className: S.modelMeta,
										children: `${translate("usage.input")} ${fmt(model.inputTokens ?? 0)} · ${translate("usage.output")} ${fmt(model.outputTokens ?? 0)} · ${translate("usage.cacheRead")} ${fmt(model.cacheReadTokens ?? 0)}${modelCost}`
									})
								]
							}, model.model);
						})
					})
				]
			});
		}

		/**
		 * Today's estimate: total, the tariff window in force, and the peak/idle
		 * split. The tariff chip carries a colored dot and a filled tint so the
		 * peak/idle state is legible at a glance instead of faint gray text.
		 * Kept separate from the panel so it can be rendered in isolation.
		 */
		function CostCard({ stats, translate }) {
			const splitPill = (tariff, label, amount) => react_jsx_runtime.jsxs("span", {
				className: S.costPill,
				"data-tariff": tariff,
				title: translate("usage.cost.note"),
				children: [
					react_jsx_runtime.jsx("span", { className: S.costPillDot, "aria-hidden": true }),
					react_jsx_runtime.jsx("span", { children: label }),
					react_jsx_runtime.jsx("b", { children: fmtCost(amount, stats.currency) })
				]
			}, tariff);
			return react_jsx_runtime.jsxs("div", {
				className: S.costCard,
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.costTop,
						children: [
							react_jsx_runtime.jsx("span", {
								className: S.costValue,
								title: translate("usage.cost.note"),
								children: fmtCost(stats.dayCost, stats.currency)
							}),
							react_jsx_runtime.jsx("span", { className: S.costLabel, children: translate("usage.cost.today") }),
							stats.tariffNow !== null && react_jsx_runtime.jsxs("span", {
								className: S.tariffChip,
								"data-tariff": stats.tariffNow,
								title: translate("usage.cost.note"),
								children: [
									react_jsx_runtime.jsx("span", { className: S.tariffDot, "aria-hidden": true }),
									translate("usage.tariff.current", {
										tariff: translate(stats.tariffNow === "peak" ? "usage.tariff.peak" : "usage.tariff.idle")
									})
								]
							})
						]
					}),
					react_jsx_runtime.jsxs("div", {
						className: S.costSplit,
						children: [
							splitPill("idle", translate("usage.cost.idle"), stats.dayCostIdle),
							splitPill("peak", translate("usage.cost.peak"), stats.dayCostPeak),
							stats.unpricedTokens > 0 && react_jsx_runtime.jsx("span", {
								className: S.costNote,
								children: translate("usage.cost.unpriced", { tokens: fmt(stats.unpricedTokens) })
							})
						]
					})
				]
			});
		}

		/**
		 * Codex-style blue calendar heatmap for one month: weekday header row,
		 * weeks as rows (Mon-first), padded with placeholders. Cells are buttons
		 * that select a day.
		 */
		function MonthHeatmap({ heat, translate, selectedKey, onSelect }) {
			const select = typeof onSelect === "function" ? onSelect : () => {};
			const weekdayLabels = [
				translate("weekday.mon"),
				translate("weekday.tue"),
				translate("weekday.wed"),
				translate("weekday.thu"),
				translate("weekday.fri"),
				translate("weekday.sat"),
				translate("weekday.sun")
			];
			return react_jsx_runtime.jsxs("div", {
				className: S.heat,
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.monthGrid,
						children: [
							react_jsx_runtime.jsx("div", {
								className: S.weekHeader,
								children: weekdayLabels.map((label) => react_jsx_runtime.jsx("span", { className: S.weekLabel, children: label }, label))
							}),
							heat.weeks.map((week, weekIndex) => react_jsx_runtime.jsx("div", {
								className: S.heatRow,
								children: week.map((cell, dayIndex) => {
									if (cell === null) return react_jsx_runtime.jsx("span", { className: S.emptyCell, "aria-hidden": true }, `${weekIndex}-${dayIndex}`);
									const tint = cellColor(cell.tokens, heat.max);
									const hit = cell.hitRate === null || cell.hitRate === void 0 ? "" : ` · ${translate("usage.hitRate")} ${fmtHit(cell.hitRate)}`;
									const isToday = cell.key === todayKey();
									return react_jsx_runtime.jsx("button", {
										type: "button",
										className: `${S.cell}${isToday ? ` ${S.cellToday}` : ""}${selectedKey === cell.key ? ` ${S.cellSelected}` : ""}`,
										style: tint.background === null ? void 0 : { background: tint.background },
										"data-on": tint.on || void 0,
										"data-strong": tint.strong || void 0,
										title: `${cell.key} · ${fmt(cell.tokens)} tokens${hit}`,
										"aria-label": `${cell.key} · ${fmt(cell.tokens)} tokens`,
										onClick: () => select(cell.key),
										children: react_jsx_runtime.jsx("span", { className: S.cellDay, children: cell.day })
									}, cell.key);
								})
							}, weekIndex))
						]
					}),
					react_jsx_runtime.jsxs("div", {
						className: S.legend,
						children: [
							react_jsx_runtime.jsx("span", { children: translate("usage.legendLess") }),
							[0.22, 0.42, 0.6, 0.8, 1].map((alpha, index) => react_jsx_runtime.jsx("span", {
								className: S.legendSwatch,
								style: { background: `color-mix(in srgb, var(--usg-blue) ${Math.round(alpha * 100)}%, transparent)` }
							}, index)),
							react_jsx_runtime.jsx("span", { children: translate("usage.legendMore") })
						]
					})
				]
			});
		}

		/** `YYYY-MM-DD` → `MM-DD 周X` display label. */
		function dayLabel(key, translate) {
			const [, month, day] = key.split("-");
			const date = new Date(Number(key.slice(0, 4)), Number(month) - 1, Number(day));
			const weekdays = [translate("weekday.short.sun"), translate("weekday.short.mon"), translate("weekday.short.tue"), translate("weekday.short.wed"), translate("weekday.short.thu"), translate("weekday.short.fri"), translate("weekday.short.sat")];
			return `${month}-${day} ${weekdays[date.getDay()]}`;
		}

		function monthName(month, translate) {
			const names = translate("month.names").split(",");
			return names[month] ?? String(month + 1);
		}

		/**
		 * Display label for a `provider/model` attribution key (the same model
		 * served by different providers must stay distinguishable).
		 */
		function modelLabelOf(key, translate) {
			if (typeof key !== "string") return "";
			const slash = key.indexOf("/");
			if (slash === -1) return key;
			const provider = key.slice(0, slash);
			const model = key.slice(slash + 1);
			const providerLabel = provider === "unknown" ? translate("usage.unknownModel") : provider;
			const modelLabel = model === "unknown" || model === "" ? translate("usage.unknownModel") : model;
			return `${providerLabel} · ${modelLabel}`;
		}
		//#endregion

		//#region locales
		/** `usageStats` namespace dictionaries (the zh key set is the source of truth). */
		const NS = "usageStats";
		const zh = {
			"panel.title": "用量与余额",
			"panel.badge": "用量/余额",
			"account.title": "供应商账户",
			"account.provider": "当前供应商",
			"account.balanceMode": "API 余额",
			"account.loading": "正在加载供应商…",
			"account.status.loading": "查询中",
			"account.status.unsupported": "不支持余额",
			"account.status.invalidResponse": "响应异常",
			"account.status.ok": "已同步",
			"account.invalidResponse": "供应商返回了无法识别的额度数据。",
			"balance.title": "账户余额",
			"balance.provider": "供应商",
			"balance.noSchemeTag": "无余额接口",
			"balance.unsupported": "该供应商没有公开的余额查询接口。",
			"balance.total": "总余额",
			"balance.remaining": "可用余额",
			"balance.used": "已使用",
			"balance.toppedUp": "充值余额",
			"balance.granted": "赠送余额",
			"balance.available": "可用",
			"balance.unavailable": "不可用",
			"balance.loading": "正在查询余额…",
			"balance.noCredential": "未配置 {ref}（请编辑 ~/.dsh/.credentials.yaml）",
			"balance.error": "余额获取失败：{message}",
			"subscription.title": "订阅额度",
			"subscription.loading": "正在查询订阅额度…",
			"subscription.error": "订阅额度获取失败：{message}",
			"subscription.status.ok": "实时",
			"subscription.status.notConfigured": "未配置",
			"subscription.status.unauthorized": "需重新登录",
			"subscription.status.rateLimited": "请求受限",
			"subscription.status.unavailable": "暂不可用",
			"subscription.window.session": "5 小时窗口",
			"subscription.window.daily": "每日窗口",
			"subscription.window.weekly": "每周窗口",
			"subscription.window.monthly": "每月窗口",
			"subscription.window.quota": "总额度",
			"subscription.window.mcp": "MCP 月度额度",
			"subscription.used": "已用 {value}%",
			"subscription.resets": "{time} 重置",
			"subscription.notConfigured": "配置 {refs} 后显示真实订阅比例。",
			"subscription.unauthorized": "凭据已失效，请更新后重试。",
			"subscription.rateLimited": "供应商暂时限制查询，请稍后重试。",
			"subscription.unavailable": "供应商没有返回可识别的额度窗口。",
			"subscription.planUnknown": "订阅计划",
			"connected.title": "接入的账号",
			"connected.summary": "CodeBuddy {codebuddy} 个 · Trae {trae} 个",
			"connected.loading": "正在查询账号额度…",
			"connected.error": "账号额度获取失败：{message}",
			"connected.empty": "尚未接入 CodeBuddy 或 Trae 账号。",
			"connected.current": "当前",
			"connected.creditUnit": "分",
			"connected.ofGranted": "总额度 {granted} 分",
			"connected.expires": "{date} 到期",
			"connected.personal": "个人版",
			"connected.enterprise": "企业版",
			"connected.traeEdition": "Trae {edition}",
			"connected.checkedIn": "今日已签到",
			"connected.depleted": "已用完",
			"connected.cooling": "冷却中",
			"connected.rateLimitedUntil": "已限流 {time} 恢复（{left}）",
			"connected.rateLimitedFor": "已限流 {left} 后恢复",
			"connected.cooldownHours": "{hours}小时{minutes}分",
			"connected.cooldownMinutes": "{minutes}分{seconds}秒",
			"connected.cooldownSeconds": "{seconds}秒",
			"connected.status.ok": "可用",
			"connected.status.error": "查询失败",
			"connected.status.expired": "登录已过期",
			"connected.switch": "切换",
			"connected.switching": "切换中…",
			"connected.switchFailed": "切换失败：{message}",
			"usage.title": "Token 用量",
			"usage.today": "今日",
			"usage.month": "本月",
			"usage.total": "累计",
			"usage.dayTotal": "总计",
			"usage.loading": "正在统计用量…",
			"usage.error": "用量统计失败：{message}",
			"usage.heatmap": "当月每日用量",
			"usage.recent": "最近 14 天",
			"usage.recent.count": "{count} 天有记录",
			"usage.legendLess": "少",
			"usage.legendMore": "多",
			"usage.back": "返回",
			"usage.hitRate": "缓存命中",
			"usage.hit.today": "今日缓存命中率",
			"usage.cost.today": "今日费用",
			"usage.cost.idle": "空闲",
			"usage.cost.peak": "高峰",
			"usage.cost.day": "费用",
			"usage.cost.unpriced": "{tokens} tokens 未计价",
			"usage.cost.note": "按 DeepSeek 官方峰谷价估算（人民币），仅含已定价模型",
			"usage.tariff.current": "当前 {tariff}",
			"usage.tariff.idle": "空闲时段",
			"usage.tariff.peak": "高峰时段",
			"usage.input": "输入",
			"usage.output": "输出",
			"usage.cacheRead": "缓存读",
			"usage.unknownModel": "未知模型",
			"usage.noModels": "这一天没有分模型数据。",
			"month.year": "{year}年{month}",
			"action.refresh": "刷新",
			"action.retry": "重试",
			"action.close": "关闭",
			"action.prevMonth": "上个月",
			"action.nextMonth": "下个月",
			"action.today": "回到今天",
			"panel.updatedAt": "更新于 {time}",
			"view.overview": "总览",
			"view.projects": "项目",
			"projects.total": "本月合计",
			"projects.totalAll": "累计合计",
			"projects.totalCost": "累计 {cost}",
			"projects.summaryMeta": "{projects} 个项目 · 本月 {month} · 今日 {today}",
			"projects.detailAllSummary": "累计 {tokens} tokens · 本月 {month} · 峰(本月) {peak}%",
			"projects.allTimeMeta": "累计 {tokens} tokens · {cost}",
			"projects.externalTotal": "外部合计",
			"projects.externalTag": "外部",
			"projects.monthSourceMeta": "本月 {cost} · {records} 条",
			"projects.count": "{count} 个项目",
			"projects.noExternal": "暂无外部统计",
			"projects.peakShare": "峰(本月) {percent}%",
			"projects.externalBadge": "+{count} 外部源",
			"projects.sources": "数据源",
			"projects.sourceCount": "{count} 个文件",
			"projects.sourceMeta": "{records} 条记录 · {cost}",
			"projects.warnings": "{count} 条警告",
			"projects.error": "项目统计失败：{message}",
			"projects.loading": "正在汇总项目用量…",
			"projects.noProjects": "暂无项目数据。",
			"projects.monthCost": "本月 {cost}",
			"projects.detailSummary": "{tokens} tokens · 高峰占比 {peak}%",
			"projects.nativeSource": "本机 DSH",
			"projects.nativeTag": "原生",
			"projects.nativeMeta": "{days} 天 · {cost}",
			"projects.days": "共 {count} 天",
			"projects.noDays": "最近 14 天没有用量。",
			"projects.unpriced": "未计价",
			"projects.sourceInvalid": "文件无效（已跳过）",
			"projects.noValidExternal": "{count} 个外部文件无效",
			"projects.scanWarnings": "{count} 条扫描警告",
			"projects.partialCost": "含未计价 token，金额为下限",
			"time.justNow": "刚刚",
			"time.minutesAgo": "{count} 分钟前",
			"time.hoursAgo": "{count} 小时前",
			"time.daysAgo": "{count} 天前",
			"weekday.mon": "一",
			"weekday.tue": "二",
			"weekday.wed": "三",
			"weekday.thu": "四",
			"weekday.fri": "五",
			"weekday.sat": "六",
			"weekday.sun": "日",
			"weekday.short.mon": "周一",
			"weekday.short.tue": "周二",
			"weekday.short.wed": "周三",
			"weekday.short.thu": "周四",
			"weekday.short.fri": "周五",
			"weekday.short.sat": "周六",
			"weekday.short.sun": "周日",
			"month.names": "1月,2月,3月,4月,5月,6月,7月,8月,9月,10月,11月,12月"
		};
		const en = {
			"panel.title": "Usage & Balance",
			"panel.badge": "Usage/Balance",
			"account.title": "Provider account",
			"account.provider": "Current provider",
			"account.balanceMode": "API balance",
			"account.loading": "Loading providers…",
			"account.status.loading": "Loading",
			"account.status.unsupported": "Balance unsupported",
			"account.status.invalidResponse": "Invalid response",
			"account.status.ok": "Synced",
			"account.invalidResponse": "The provider returned unrecognized quota data.",
			"balance.title": "Account balance",
			"balance.provider": "Provider",
			"balance.noSchemeTag": "no balance API",
			"balance.unsupported": "This provider has no public balance interface.",
			"balance.total": "Total balance",
			"balance.remaining": "Available balance",
			"balance.used": "Used",
			"balance.toppedUp": "Topped up",
			"balance.granted": "Granted",
			"balance.available": "available",
			"balance.unavailable": "unavailable",
			"balance.loading": "Fetching balance…",
			"balance.noCredential": "{ref} is not configured (edit ~/.dsh/.credentials.yaml)",
			"balance.error": "Balance fetch failed: {message}",
			"subscription.title": "Subscription usage",
			"subscription.loading": "Fetching subscription usage…",
			"subscription.error": "Subscription usage failed: {message}",
			"subscription.status.ok": "Live",
			"subscription.status.notConfigured": "Not configured",
			"subscription.status.unauthorized": "Sign in again",
			"subscription.status.rateLimited": "Rate limited",
			"subscription.status.unavailable": "Unavailable",
			"subscription.window.session": "5-hour window",
			"subscription.window.daily": "Daily window",
			"subscription.window.weekly": "Weekly window",
			"subscription.window.monthly": "Monthly window",
			"subscription.window.quota": "Total quota",
			"subscription.window.mcp": "Monthly MCP quota",
			"subscription.used": "{value}% used",
			"subscription.resets": "Resets {time}",
			"subscription.notConfigured": "Configure {refs} to show live subscription usage.",
			"subscription.unauthorized": "The credential has expired; update it and retry.",
			"subscription.rateLimited": "The provider is rate limiting checks; retry later.",
			"subscription.unavailable": "The provider returned no recognizable quota windows.",
			"subscription.planUnknown": "Subscription plan",
			"connected.title": "Connected accounts",
			"connected.summary": "{codebuddy} CodeBuddy · {trae} Trae",
			"connected.loading": "Loading account quota…",
			"connected.error": "Account quota failed: {message}",
			"connected.empty": "No CodeBuddy or Trae account is connected.",
			"connected.current": "active",
			"connected.creditUnit": "credits",
			"connected.ofGranted": "{granted} credits granted",
			"connected.expires": "ends {date}",
			"connected.personal": "Personal",
			"connected.enterprise": "Enterprise",
			"connected.traeEdition": "Trae {edition}",
			"connected.checkedIn": "checked in today",
			"connected.depleted": "used up",
			"connected.cooling": "cooling down",
			"connected.rateLimitedUntil": "limited until {time} ({left})",
			"connected.rateLimitedFor": "limited, {left} left",
			"connected.cooldownHours": "{hours}h {minutes}m",
			"connected.cooldownMinutes": "{minutes}m {seconds}s",
			"connected.cooldownSeconds": "{seconds}s",
			"connected.status.ok": "ready",
			"connected.status.error": "failed",
			"connected.status.expired": "signed out",
			"connected.switch": "Switch",
			"connected.switching": "Switching…",
			"connected.switchFailed": "Switch failed: {message}",
			"usage.title": "Token usage",
			"usage.today": "Today",
			"usage.month": "This month",
			"usage.total": "All time",
			"usage.dayTotal": "Total",
			"usage.loading": "Aggregating usage…",
			"usage.error": "Usage aggregation failed: {message}",
			"usage.heatmap": "Daily usage this month",
			"usage.recent": "Last 14 days",
			"usage.recent.count": "{count} days recorded",
			"usage.legendLess": "Less",
			"usage.legendMore": "More",
			"usage.back": "Back",
			"usage.hitRate": "Cache hit",
			"usage.hit.today": "Today's cache hit rate",
			"usage.cost.today": "Today's cost",
			"usage.cost.idle": "Idle",
			"usage.cost.peak": "Peak",
			"usage.cost.day": "Cost",
			"usage.cost.unpriced": "{tokens} tokens unpriced",
			"usage.cost.note": "Estimated at DeepSeek's published peak/idle rates (CNY), priced models only",
			"usage.tariff.current": "Now {tariff}",
			"usage.tariff.idle": "idle",
			"usage.tariff.peak": "peak",
			"usage.input": "Input",
			"usage.output": "Output",
			"usage.cacheRead": "Cache read",
			"usage.unknownModel": "Unknown model",
			"usage.noModels": "No per-model data for this day.",
			"month.year": "{month} {year}",
			"action.refresh": "Refresh",
			"action.retry": "Retry",
			"action.close": "Close",
			"action.prevMonth": "Previous month",
			"action.nextMonth": "Next month",
			"action.today": "Today",
			"panel.updatedAt": "Updated at {time}",
			"view.overview": "Overview",
			"view.projects": "Projects",
			"projects.total": "This month",
			"projects.totalAll": "All-time total",
			"projects.totalCost": "{cost} all time",
			"projects.summaryMeta": "{projects} projects · {month} this month · {today} today",
			"projects.detailAllSummary": "{tokens} tokens all time · {month} this month · peak {peak}% (month)",
			"projects.allTimeMeta": "{tokens} tokens all time · {cost}",
			"projects.externalTotal": "External total",
			"projects.externalTag": "external",
			"projects.monthSourceMeta": "{cost} this month · {records} records",
			"projects.count": "{count} projects",
			"projects.noExternal": "No external stats",
			"projects.peakShare": "peak {percent}% (month)",
			"projects.externalBadge": "+{count} external",
			"projects.sources": "Data sources",
			"projects.sourceCount": "{count} files",
			"projects.sourceMeta": "{records} records · {cost}",
			"projects.warnings": "{count} warnings",
			"projects.error": "Project aggregation failed: {message}",
			"projects.loading": "Aggregating project usage…",
			"projects.noProjects": "No project data yet.",
			"projects.monthCost": "{cost} this month",
			"projects.detailSummary": "{tokens} tokens · peak share {peak}%",
			"projects.nativeSource": "Local DSH",
			"projects.nativeTag": "native",
			"projects.nativeMeta": "{days} days · {cost}",
			"projects.days": "{count} days",
			"projects.noDays": "No usage in the last 14 days.",
			"projects.unpriced": "unpriced",
			"projects.sourceInvalid": "invalid file (skipped)",
			"projects.noValidExternal": "{count} invalid external file(s)",
			"projects.scanWarnings": "{count} scan warnings",
			"projects.partialCost": "contains unpriced tokens; amount is a lower bound",
			"time.justNow": "just now",
			"time.minutesAgo": "{count} min ago",
			"time.hoursAgo": "{count} h ago",
			"time.daysAgo": "{count} d ago",
			"weekday.mon": "M",
			"weekday.tue": "T",
			"weekday.wed": "W",
			"weekday.thu": "T",
			"weekday.fri": "F",
			"weekday.sat": "S",
			"weekday.sun": "S",
			"weekday.short.mon": "Mon",
			"weekday.short.tue": "Tue",
			"weekday.short.wed": "Wed",
			"weekday.short.thu": "Thu",
			"weekday.short.fri": "Fri",
			"weekday.short.sat": "Sat",
			"weekday.short.sun": "Sun",
			"month.names": "Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec"
		};
		//#endregion

		//#region plugin body
		/** Services required by the client plugin body. */
		const inject = ["slots", "locale"];

		/**
		 * Client plugin body: register the dictionaries and the sidebar footer action.
		 * @param ctx - client root context.
		 */
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "usage-stats: dictionaries");
			ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({
				name: "sidebar.footer.action",
				id: "usage-stats",
				locale: NS,
				order: 10
			}, UsageStatsPanel));
		}
		//#endregion

		exports.apply = apply;
		exports.inject = inject;
		exports.UsageStatsPanel = UsageStatsPanel;
		exports.CostCard = CostCard;
		exports.DayDetail = DayDetail;
		exports.ProviderAccountCard = ProviderAccountCard;
		exports.MonthHeatmap = MonthHeatmap;
		exports.buildMonthHeatmap = buildMonthHeatmap;
		exports.cellColor = cellColor;
		exports.createLoader = createLoader;
		exports.buildProviderChoices = buildProviderChoices;
		exports.modelLabelOf = modelLabelOf;
		exports.fmt = fmt;
		exports.fmtCurrency = fmtCurrency;
		exports.fmtCost = fmtCost;
		return module.exports;
	}
});

