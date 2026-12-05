package com.mcauto.mclauncher;

import com.google.gson.JsonObject;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.CommonComponents;
import net.minecraft.network.chat.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Someone's stats, if they let you see them. */
public final class StatsScreen extends Screen {
	private static final String[][] LINES = {
		{"playHours", "mclauncher.stats.play", "%.1f"},
		{"deaths", "mclauncher.stats.deaths", "%.0f"},
		{"sinceDeathHours", "mclauncher.stats.since_death", "%.1f"},
		{"mobKills", "mclauncher.stats.mob_kills", "%.0f"},
		{"playerKills", "mclauncher.stats.player_kills", "%.0f"},
		{"damageDealt", "mclauncher.stats.damage_dealt", "%.0f"},
		{"damageTaken", "mclauncher.stats.damage_taken", "%.0f"},
		{"walkedKm", "mclauncher.stats.walked", "%.1f"},
	};

	private final Screen parent;
	private final List<Component[]> rows = new ArrayList<>();
	private final Component empty;

	public StatsScreen(Screen parent, JsonObject view) {
		super(Component.translatable("mclauncher.stats.title", view.get("name").getAsString()));
		this.parent = parent;
		JsonObject s = view.has("stats") ? view.getAsJsonObject("stats") : null;
		if (s != null && !s.has("missing")) {
			for (String[] l : LINES) {
				if (!s.has(l[0])) continue;
				rows.add(new Component[] {Component.translatable(l[1]), Component.literal(String.format(Locale.ROOT, l[2], s.get(l[0]).getAsDouble()))});
			}
		}
		empty = rows.isEmpty() ? Component.translatable("mclauncher.stats.none") : null;
	}

	@Override
	protected void init() {
		addRenderableWidget(Button.builder(CommonComponents.GUI_BACK, b -> onClose()).bounds(width / 2 - 100, height - 28, 200, 20).build());
	}

	@Override
	public void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float delta) {
		super.extractRenderState(g, mx, my, delta);
		int cx = width / 2;
		g.centeredText(font, title, cx, 16, 0xFFFFFFFF);
		if (empty != null) {
			g.centeredText(font, empty, cx, 60, 0xFFBFBFBF);
			return;
		}
		int y = 44;
		for (Component[] r : rows) {
			g.text(font, r[0], cx - 110, y, 0xFFBFBFBF, true);
			g.text(font, r[1], cx + 110 - font.width(r[1]), y, 0xFFFFD98F, true);
			y += 14;
		}
	}

	@Override
	public void onClose() {
		minecraft.gui.setScreen(parent);
	}
}
