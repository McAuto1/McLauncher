package com.mcauto.mclauncher;

import com.google.gson.JsonObject;
import com.mcauto.mclauncher.mixin.AbstractContainerScreenAccessor;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractButton;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.gui.narration.NarrationElementOutput;
import net.minecraft.client.gui.screens.inventory.InventoryScreen;
import net.minecraft.client.input.InputWithModifiers;
import net.minecraft.network.chat.Component;

/**
 * Private stats: an eye and a number in the inventory's top right corner. The number is how many people may see
 * something of yours. Clicking it opens {@link ShareScreen}. The Paper plugin keeps the list and decides.
 */
public final class Sharing {
	static volatile int count;
	/** The last {"share":...} state, and a counter that goes up when it changes. */
	static volatile JsonObject state;
	static volatile int version;

	private Sharing() {}

	static void register() {
		ScreenEvents.AFTER_INIT.register((mc, screen, width, height) -> {
			if (!(screen instanceof InventoryScreen inv) || !ClientPlayNetworking.canSend(SharePayload.TYPE)) return;
			AbstractContainerScreenAccessor at = (AbstractContainerScreenAccessor) inv;
			Eye eye = new Eye();
			Runnable place = () -> {
				eye.setX(at.mclauncher$left() + at.mclauncher$width() - eye.getWidth() - 5);
				eye.setY(at.mclauncher$top() + 4);
			};
			place.run();
			Screens.getWidgets(screen).add(eye);
			// The recipe book moves the panel: follow it.
			ScreenEvents.afterTick(screen).register(s -> place.run());
		});
	}

	static void clear() {
		count = 0;
		state = null;
		version++;
	}

	static void receive(JsonObject o) {
		if (o.has("shareCount")) count = o.get("shareCount").getAsInt();
		if (o.has("share") && o.get("share").isJsonObject()) {
			state = o.getAsJsonObject("share");
			version++;
		}
		if (o.has("view") && o.get("view").isJsonObject()) {
			Minecraft mc = Minecraft.getInstance();
			if (mc.gui.screen() instanceof ShareScreen s) mc.gui.setScreen(new StatsScreen(s, o.getAsJsonObject("view")));
		}
	}

	static void request(JsonObject req) {
		if (ClientPlayNetworking.canSend(SharePayload.TYPE)) ClientPlayNetworking.send(new SharePayload(req.toString()));
	}

	/** Small eye + count. */
	static final class Eye extends AbstractButton {
		/** 9x5 eye, row by row: 1 = outline, 2 = pupil. */
		private static final String[] EYE = {
			"..11111..",
			".1.....1.",
			"1...2...1",
			".1.....1.",
			"..11111..",
		};

		Eye() {
			super(0, 0, 24, 12, Component.empty());
			setTooltip(Tooltip.create(Component.translatable("mclauncher.share.eye_tip")));
		}

		@Override public void onPress(InputWithModifiers input) {
			Minecraft mc = Minecraft.getInstance();
			mc.gui.setScreen(new ShareScreen(mc.gui.screen()));
		}

		@Override protected void extractContents(GuiGraphicsExtractor g, int mx, int my, float delta) {
			int x = getX(), y = getY();
			boolean hover = isHoveredOrFocused();
			g.fill(x, y, x + width, y + height, hover ? 0xFF6E6E6E : 0xFF8B8B8B);
			g.fill(x, y, x + width - 1, y + 1, 0xFFFFFFFF);
			g.fill(x, y, x + 1, y + height - 1, 0xFFFFFFFF);
			g.fill(x + 1, y + height - 1, x + width, y + height, 0xFF373737);
			g.fill(x + width - 1, y + 1, x + width, y + height, 0xFF373737);
			int ex = x + 3, ey = y + 4;
			int line = count > 0 ? 0xFF2D6BD6 : 0xFF3F3F3F;
			for (int r = 0; r < EYE.length; r++) {
				for (int c = 0; c < EYE[r].length(); c++) {
					char ch = EYE[r].charAt(c);
					if (ch == '.') continue;
					int col = ch == '2' ? (count > 0 ? 0xFF14224A : 0xFF3F3F3F) : line;
					g.fill(ex + c, ey + r, ex + c + 1, ey + r + 1, col);
				}
			}
			Minecraft mc = Minecraft.getInstance();
			g.text(mc.font, String.valueOf(count), x + 14, y + 2, count > 0 ? 0xFF1E3F8A : 0xFF3F3F3F, false);
		}

		@Override protected void updateWidgetNarration(NarrationElementOutput out) {
			defaultButtonNarrationText(out);
		}
	}
}
