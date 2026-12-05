package com.mcauto.mclauncher;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.network.chat.Component;
import com.mojang.blaze3d.platform.InputConstants;

/** Answer a McLauncher DM without leaving the game. Tab picks who (the last few people who wrote), Enter sends. */
public final class ReplyScreen extends Screen {
	private EditBox box;
	private int who;
	private Component status = Component.empty();
	private boolean sending;

	public ReplyScreen() {
		super(Component.translatable("mclauncher.dm.reply_title"));
	}

	@Override
	protected void init() {
		int w = Math.min(300, width - 40);
		box = new EditBox(font, width / 2 - w / 2, height / 2 - 10, w, 20, Component.translatable("mclauncher.dm.reply_title"));
		box.setMaxLength(1000);
		addRenderableWidget(box);
		addRenderableWidget(Button.builder(Component.translatable("mclauncher.dm.send"), b -> send())
			.bounds(width / 2 - w / 2, height / 2 + 16, w, 20).build());
		setInitialFocus(box);
	}

	private Link.Dm target() {
		return Link.recent.isEmpty() ? null : Link.recent.get(Math.floorMod(who, Link.recent.size()));
	}

	@Override
	public boolean keyPressed(KeyEvent e) {
		if (e.key() == InputConstants.KEY_RETURN || e.key() == InputConstants.KEY_NUMPADENTER) {
			send();
			return true;
		}
		if (e.key() == InputConstants.KEY_TAB && !Link.recent.isEmpty()) {
			who++;
			return true;
		}
		return super.keyPressed(e);
	}

	private void send() {
		Link.Dm t = target();
		String body = box.getValue().strip();
		if (t == null || body.isEmpty() || sending) return;
		sending = true;
		status = Component.translatable("mclauncher.dm.sending");
		Link.send(t.from(), body, result -> {
			sending = false;
			if (result.equals("ok")) {
				if (minecraft.player != null) minecraft.gui.hud.getChat().addClientSystemMessage(Component.translatable("mclauncher.dm.sent", t.name(), body).withColor(0xB58CDB));
				onClose();
			} else {
				status = Component.literal(result).withColor(0xFF6B5B);
			}
		});
	}

	@Override
	public void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float delta) {
		super.extractRenderState(g, mx, my, delta);
		Link.Dm t = target();
		Component to = t == null
			? Component.translatable("mclauncher.dm.nobody")
			: Component.translatable(Link.recent.size() > 1 ? "mclauncher.dm.to_tab" : "mclauncher.dm.to", t.name());
		g.centeredText(font, to, width / 2, height / 2 - 26, 0xFFD9B3FF);
		g.centeredText(font, status, width / 2, height / 2 + 42, 0xFFBFBFBF);
	}

	@Override
	public boolean isPauseScreen() { return false; }
}
