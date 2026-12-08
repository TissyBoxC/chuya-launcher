import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Cpu,
  ExternalLink,
  Gamepad2,
  KeyRound,
  MailCheck,
  RotateCcw,
  Save,
  Server,
  SlidersHorizontal
} from "lucide-react";
import { get, put } from "../api";
import {
  InlineLoader,
  LoadingBlock,
  PageHeader,
  Panel,
  Toggle
} from "../components/UI";
import { useToast } from "../components/Toast";
import type { EditableConfig, LauncherConfig } from "../types";

type SettingsTab = "server" | "auth" | "game" | "experience";

function toEditable(config: LauncherConfig): EditableConfig {
  const {
    id: _id,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    ...editable
  } = config;
  return editable;
}

function TabButton({
  active,
  icon: Icon,
  children,
  onClick
}: {
  active: boolean;
  icon: typeof Server;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`settings-tab ${active ? "is-active" : ""}`}
      onClick={onClick}
    >
      <Icon size={16} />
      {children}
    </button>
  );
}

export function SettingsPage() {
  const { notify } = useToast();
  const [form, setForm] = useState<EditableConfig | null>(null);
  const [initial, setInitial] = useState<EditableConfig | null>(null);
  const [tab, setTab] = useState<SettingsTab>("server");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const config = await get<LauncherConfig>("/admin/config");
      const editable = toEditable(config);
      setForm(editable);
      setInitial(editable);
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "读取配置失败。", "error");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const update = <Key extends keyof EditableConfig>(
    key: Key,
    value: EditableConfig[Key]
  ) => {
    setForm((current) => (current ? { ...current, [key]: value } : current));
  };

  const save = async () => {
    if (!form) {
      return;
    }
    if (form.minMemoryMb > form.maxMemoryMb) {
      notify("最小内存不能大于最大内存。", "error");
      setTab("game");
      return;
    }
    if (
      form.defaultMemoryMb < form.minMemoryMb ||
      form.defaultMemoryMb > form.maxMemoryMb
    ) {
      notify("默认内存必须位于最小和最大内存之间。", "error");
      setTab("game");
      return;
    }
    setSaving(true);
    try {
      const updated = await put<LauncherConfig>("/admin/config", form);
      const editable = toEditable(updated);
      setForm(editable);
      setInitial(editable);
      notify("配置已保存，启动器下次刷新即可获取。", "success");
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "保存配置失败。", "error");
    } finally {
      setSaving(false);
    }
  };

  if (loading || !form) {
    return <LoadingBlock label="正在读取启动器配置" />;
  }

  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  return (
    <div className="page">
      <PageHeader
        eyebrow="LAUNCHER SETTINGS / 启动器配置"
        title="调整根系生长的方向。"
        description="这些配置会通过启动器公开接口下发，不需要重新打包客户端。"
        actions={
          <>
            <button
              type="button"
              className="button button--ghost"
              onClick={() => setForm(initial)}
              disabled={!dirty || saving}
            >
              <RotateCcw size={15} />
              撤销修改
            </button>
            <button
              type="button"
              className="button button--primary"
              onClick={() => void save()}
              disabled={!dirty || saving}
            >
              {saving ? <InlineLoader label="保存中" /> : <Save size={16} />}
              {!saving && "保存配置"}
            </button>
          </>
        }
      />

      <div className="settings-layout">
        <aside className="settings-nav">
          <TabButton
            active={tab === "server"}
            icon={Server}
            onClick={() => setTab("server")}
          >
            服务器
          </TabButton>
          <TabButton
            active={tab === "auth"}
            icon={KeyRound}
            onClick={() => setTab("auth")}
          >
            外置登录
          </TabButton>
          <TabButton
            active={tab === "game"}
            icon={Gamepad2}
            onClick={() => setTab("game")}
          >
            游戏与启动
          </TabButton>
          <TabButton
            active={tab === "experience"}
            icon={SlidersHorizontal}
            onClick={() => setTab("experience")}
          >
            体验与公告
          </TabButton>
          <div className={`settings-dirty ${dirty ? "is-dirty" : ""}`}>
            <span />
            {dirty ? "有未保存的修改" : "配置已同步"}
          </div>
        </aside>

        <div className="settings-content">
          {tab === "server" && (
            <>
              <Panel
                title="世界身份"
                eyebrow="SERVER IDENTITY"
                className="settings-panel"
              >
                <div className="form-grid">
                  <label className="field">
                    <span className="field__label">服务器名称</span>
                    <input
                      value={form.serverName}
                      onChange={(event) => update("serverName", event.target.value)}
                      maxLength={40}
                    />
                    <small>显示在启动器登录页、主页与窗口标题。</small>
                  </label>
                  <label className="field">
                    <span className="field__label">启动器标语</span>
                    <input
                      value={form.serverTagline}
                      onChange={(event) => update("serverTagline", event.target.value)}
                      maxLength={120}
                    />
                  </label>
                  <label className="field field--wide">
                    <span className="field__label">世界简介</span>
                    <textarea
                      value={form.serverDescription}
                      onChange={(event) => update("serverDescription", event.target.value)}
                      rows={3}
                      maxLength={300}
                    />
                  </label>
                </div>
              </Panel>

              <Panel
                title="强制连接地址"
                eyebrow="DIRECT CONNECT"
                className="settings-panel"
              >
                <div className="form-grid form-grid--three">
                  <label className="field field--span-2">
                    <span className="field__label">服务器地址</span>
                    <input
                      value={form.serverHost}
                      onChange={(event) => update("serverHost", event.target.value)}
                      placeholder="103.79.184.61"
                      spellCheck={false}
                    />
                    <small>只填域名或 IP，不要带端口与协议。</small>
                  </label>
                  <label className="field">
                    <span className="field__label">端口</span>
                    <input
                      type="number"
                      value={form.serverPort}
                      onChange={(event) =>
                        update("serverPort", Number(event.target.value) || 25565)
                      }
                      min={1}
                      max={65_535}
                    />
                  </label>
                </div>
                <div className="config-preview">
                  <span>启动器将强制连接</span>
                  <code>
                    {form.serverHost || "mc.example.com"}
                    {form.serverPort !== 25565 ? `:${form.serverPort}` : ""}
                  </code>
                </div>
              </Panel>

              <Panel
                title="维护状态"
                eyebrow="MAINTENANCE"
                className="settings-panel"
              >
                <Toggle
                  checked={form.maintenanceMode}
                  onChange={(value) => update("maintenanceMode", value)}
                  label="开启维护模式"
                  description="启动器会显示维护提示并禁用启动游戏，但管理台和登录仍可用。"
                />
                <label className="field">
                  <span className="field__label">维护提示</span>
                  <textarea
                    value={form.maintenanceMessage}
                    onChange={(event) => update("maintenanceMessage", event.target.value)}
                    rows={3}
                    maxLength={500}
                  />
                </label>
              </Panel>
            </>
          )}

          {tab === "auth" && (
            <>
              <div className="settings-notice">
                <AlertTriangle size={19} />
                <div>
                  <strong>只支持外置登录，不提供离线登录。</strong>
                  <p>
                    启动器会把账号密码直接提交给这里的 Blessing Skin Yggdrasil
                    地址；后端不保存密码。注册与邮箱验证通过启动器内嵌皮肤站页面完成。
                  </p>
                </div>
              </div>
              <div className="settings-notice settings-notice--neutral">
                <MailCheck size={19} />
                <div>
                  <strong>注册与邮箱验证由自建皮肤站负责。</strong>
                  <p>
                    请先在 Blessing Skin 中开启邮箱验证并配置 SMTP，再把注册页与找回密码页
                    填入下方。启动器只打开隔离的皮肤站窗口，不会保存密码，也不提供离线登录。
                  </p>
                </div>
              </div>
              <Panel
                title="皮肤站与 Yggdrasil"
                eyebrow="AUTHENTICATION"
                className="settings-panel"
              >
                <div className="form-grid">
                  <label className="field field--wide">
                    <span className="field__label">Yggdrasil API 根地址</span>
                    <input
                      value={form.yggdrasilBaseUrl}
                      onChange={(event) => update("yggdrasilBaseUrl", event.target.value)}
                      placeholder="https://chuya.103-79-184-61.sslip.io/api/yggdrasil"
                      spellCheck={false}
                    />
                    <small>
                      后端会自动追加 /authserver/authenticate 等标准路径；该地址也用于
                      authlib-injector。
                    </small>
                  </label>
                  <label className="field field--wide">
                    <span className="field__label">皮肤站主页</span>
                    <div className="input-with-action">
                      <input
                        value={form.skinSiteUrl}
                        onChange={(event) => update("skinSiteUrl", event.target.value)}
                        spellCheck={false}
                      />
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => window.open(form.skinSiteUrl, "_blank", "noopener")}
                        aria-label="打开皮肤站"
                      >
                        <ExternalLink size={16} />
                      </button>
                    </div>
                  </label>
                  <label className="field field--wide">
                    <span className="field__label">OAuth 授权服务根地址</span>
                    <input
                      value={form.oauthIssuerUrl}
                      onChange={(event) =>
                        update("oauthIssuerUrl", event.target.value)
                      }
                      placeholder="https://auth.chuya.103-79-184-61.sslip.io"
                      spellCheck={false}
                    />
                    <small>
                      拖拽登录使用。填写 Janus OIDC 根地址，后端会自动追加 /token。
                    </small>
                  </label>
                  <label className="field">
                    <span className="field__label">OAuth 客户端 ID</span>
                    <input
                      value={form.oauthClientId}
                      onChange={(event) =>
                        update("oauthClientId", event.target.value)
                      }
                      placeholder="1"
                      spellCheck={false}
                    />
                    <small>
                      拖拽登录使用。公共客户端填写 1，token_endpoint_auth_method=none。
                    </small>
                  </label>
                  <label className="field">
                    <span className="field__label">注册页面</span>
                    <input
                      value={form.registrationUrl}
                      onChange={(event) => update("registrationUrl", event.target.value)}
                      spellCheck={false}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">忘记密码页面</span>
                    <input
                      value={form.forgotPasswordUrl}
                      onChange={(event) =>
                        update("forgotPasswordUrl", event.target.value)
                      }
                      spellCheck={false}
                    />
                  </label>
                  <label className="field field--wide">
                    <span className="field__label">头像地址模板</span>
                    <input
                      value={form.avatarUrlTemplate}
                      onChange={(event) =>
                        update("avatarUrlTemplate", event.target.value)
                      }
                      spellCheck={false}
                    />
                    <small>
                      支持 {"{uuid}"} 与 {"{username}"} 占位符。可改成自建皮肤站头像接口。
                    </small>
                  </label>
                </div>
              </Panel>
            </>
          )}

          {tab === "game" && (
            <>
              <Panel
                title="版本与 Java"
                eyebrow="VERSION & RUNTIME"
                className="settings-panel"
              >
                <div className="form-grid form-grid--three">
                  <label className="field">
                    <span className="field__label">默认游戏版本</span>
                    <input
                      value={form.defaultVersion}
                      onChange={(event) => update("defaultVersion", event.target.value)}
                      placeholder="Clark"
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Minecraft 版本</span>
                    <input
                      value={form.gameVersion}
                      onChange={(event) => update("gameVersion", event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">加载器标识</span>
                    <input
                      value={form.loaderVersion}
                      onChange={(event) => update("loaderVersion", event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">推荐 Java 主版本</span>
                    <div className="input-with-suffix">
                      <Cpu size={16} />
                      <input
                        type="number"
                        value={form.recommendedJavaMajor}
                        onChange={(event) =>
                          update(
                            "recommendedJavaMajor",
                            Number(event.target.value) || 21
                          )
                        }
                        min={8}
                        max={64}
                      />
                      <span>Java</span>
                    </div>
                  </label>
                  <label className="field">
                    <span className="field__label">启动器最低版本</span>
                    <input
                      value={form.launcherMinVersion}
                      onChange={(event) =>
                        update("launcherMinVersion", event.target.value)
                      }
                    />
                  </label>
                </div>
              </Panel>

              <Panel
                title="内存分配"
                eyebrow="MEMORY BUDGET"
                className="settings-panel"
              >
                <div className="form-grid form-grid--three">
                  <label className="field">
                    <span className="field__label">最小内存</span>
                    <div className="input-with-suffix">
                      <input
                        type="number"
                        value={form.minMemoryMb}
                        onChange={(event) =>
                          update("minMemoryMb", Number(event.target.value) || 4096)
                        }
                        min={512}
                        step={512}
                      />
                      <span>MB</span>
                    </div>
                  </label>
                  <label className="field">
                    <span className="field__label">默认内存</span>
                    <div className="input-with-suffix">
                      <input
                        type="number"
                        value={form.defaultMemoryMb}
                        onChange={(event) =>
                          update(
                            "defaultMemoryMb",
                            Number(event.target.value) || 8192
                          )
                        }
                        min={512}
                        step={512}
                      />
                      <span>MB</span>
                    </div>
                  </label>
                  <label className="field">
                    <span className="field__label">最大内存</span>
                    <div className="input-with-suffix">
                      <input
                        type="number"
                        value={form.maxMemoryMb}
                        onChange={(event) =>
                          update("maxMemoryMb", Number(event.target.value) || 16384)
                        }
                        min={1024}
                        step={512}
                      />
                      <span>MB</span>
                    </div>
                  </label>
                </div>
                <div className="memory-scale" aria-hidden="true">
                  <span className="memory-scale__fill" />
                  <i
                    style={{
                      left: `${Math.min(
                        100,
                        Math.max(
                          0,
                          ((form.defaultMemoryMb - form.minMemoryMb) /
                            Math.max(1, form.maxMemoryMb - form.minMemoryMb)) *
                            100
                        )
                      )}%`
                    }}
                  />
                </div>
                <p className="settings-hint">
                  推荐 8192 MB。科技整合包不建议低于 6144 MB；32 位 Java 无法使用超过
                  1.5 GB 的内存。
                </p>
              </Panel>

              <Panel
                title="启动行为"
                eyebrow="LAUNCH BEHAVIOUR"
                className="settings-panel"
              >
                <Toggle
                  checked={form.autoConnect}
                  onChange={(value) => update("autoConnect", value)}
                  label="强制直接进入服务器"
                  description="通过 Minecraft quickPlay 参数连接；无法进入服务器时显示错误而不是普通主菜单。"
                />
                <Toggle
                  checked={form.forceExitOnEsc}
                  onChange={(value) => update("forceExitOnEsc", value)}
                  label="ESC 直接退出回启动器"
                  description="需要整合包内安装初芽伴随模组；ESC 不再打开游戏暂停菜单，而是关闭游戏并恢复启动器。"
                />
                <Toggle
                  checked={form.allowMultiplayerScreen}
                  onChange={(value) => update("allowMultiplayerScreen", value)}
                  label="允许多人游戏菜单"
                  description="默认关闭。开启后玩家可在游戏内切换到其他服务器，不建议用于强制进服场景。"
                />
              </Panel>
            </>
          )}

          {tab === "experience" && (
            <>
              <Panel
                title="公告兜底文案"
                eyebrow="FALLBACK COPY"
                className="settings-panel"
              >
                <label className="field">
                  <span className="field__label">没有公告时显示</span>
                  <textarea
                    value={form.announcementFallback}
                    onChange={(event) =>
                      update("announcementFallback", event.target.value)
                    }
                    rows={4}
                    maxLength={500}
                  />
                  <small>当公告库为空或接口暂时不可用时，启动器仍会显示这段文字。</small>
                </label>
              </Panel>
              <div className="settings-notice settings-notice--neutral">
                <SlidersHorizontal size={19} />
                <div>
                  <strong>启动器刷新策略</strong>
                  <p>
                    启动器每次启动、打开设置页和登录成功时都会重新拉取公开配置。
                    修改后无需重启后端，也无需重新分发安装包。
                  </p>
                </div>
              </div>
            </>
          )}

          <div className="settings-savebar">
            <div>
              <strong>{dirty ? "配置尚未保存" : "所有修改已生效"}</strong>
              <span>
                {dirty
                  ? "保存后启动器将在下一次刷新时读取。"
                  : "当前值与数据库一致。"}
              </span>
            </div>
            <button
              type="button"
              className="button button--primary"
              onClick={() => void save()}
              disabled={!dirty || saving}
            >
              {saving ? <InlineLoader label="保存中" /> : <Save size={16} />}
              {!saving && "保存配置"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
