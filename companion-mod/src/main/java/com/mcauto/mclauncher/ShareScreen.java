package com.mcauto.mclauncher;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.CommonComponents;
import net.minecraft.network.chat.Component;

import java.util.ArrayList;
import java.util.List;

/**
 * Who may see what of yours (stats, inventory, armor, ender chest), and what others share with you.
 * Everything is off until you turn it on. The server keeps the list and only sends what is allowed.
 */
public final class ShareScreen extends Screen {
	private static final List<String> PARTS = List.of("stats", "inventory", "armor", "ender");
	private static final int ROW = 22;
	private static final int ON = 0x7CE36B;
	private static final int OFF = 0x8A8A8A;

	private final Screen parent;
	private boolean mineTab = true;
	private int page;
	private int seen = -1;

	private record Row(String uuid, String name, boolean flag, List<String> parts) {}

	public ShareScreen(Screen parent) {
		super(Component.translatable("mclauncher.share.title"));
		this.parent = parent;
		JsonObject req = new JsonObject();
		req.addProperty("op", "get");
		Sharing.request(req);
	}

	@Override
	protected void init() {
		seen = Sharing.version;
		int cx = width / 2;
		Button mine = Button.builder(Component.translatable("mclauncher.share.tab_mine"), b -> { mineTab = true; page = 0; rebuildWidgets(); })
			.bounds(cx - 152, 30, 150, 20).build();
		Button theirs = Button.builder(Component.translatable("mclauncher.share.tab_theirs"), b -> { mineTab = false; page = 0; rebuildWidgets(); })
			.bounds(cx + 2, 30, 150, 20).build();
		mine.active = !mineTab;
		theirs.active = mineTab;
		addRenderableWidget(mine);
		addRenderableWidget(theirs);

		List<Row> rows = rows();
		int perPage = Math.max(1, (height - 60 - 90) / ROW);
		int pages = Math.max(1, (rows.size() + perPage - 1) / perPage);
		page = Math.min(page, pages - 1);
		int y = 72;
		for (int i = page * perPage; i < rows.size() && i < (page + 1) * perPage; i++) {
			Row r = rows.get(i);
			int bx = cx - 30;
			if (mineTab) {
				for (String part : PARTS) {
					boolean on = r.parts().contains(part);
					addRenderableWidget(Button.builder(Component.translatable("mclauncher.share.part." + part).withColor(on ? ON : OFF), b -> toggle(r, part))
						.bounds(bx, y, 44, 18).build());
					bx += 46;
				}
			} else {
				boolean inv = r.parts().contains("inventory") || r.parts().contains("armor");
				addPart(bx, y, "mclauncher.share.see_stats", r.parts().contains("stats"), () -> view(r));
				addPart(bx + 62, y, "mclauncher.share.see_inventory", inv && r.flag(), () -> open(r, "inventory"));
				addPart(bx + 124, y, "mclauncher.share.see_ender", r.parts().contains("ender") && r.flag(), () -> open(r, "ender"));
			}
			y += ROW;
		}
		if (pages > 1) {
			Button prev = Button.builder(Component.literal("<"), b -> { page--; rebuildWidgets(); }).bounds(cx - 152, height - 52, 20, 20).build();
			Button next = Button.builder(Component.literal(">"), b -> { page++; rebuildWidgets(); }).bounds(cx + 132, height - 52, 20, 20).build();
			prev.active = page > 0;
			next.active = page < pages - 1;
			addRenderableWidget(prev);
			addRenderableWidget(next);
		}
		addRenderableWidget(Button.builder(CommonComponents.GUI_DONE, b -> onClose()).bounds(cx - 100, height - 28, 200, 20).build());
	}

	private void addPart(int x, int y, String key, boolean active, Runnable run) {
		Button b = Button.builder(Component.translatable(key), btn -> run.run()).bounds(x, y, 60, 18).build();
		b.active = active;
		addRenderableWidget(b);
	}

	/** Mine: everyone (teammates first) with what they may see. Theirs: people who share with me. */
	private List<Row> rows() {
		JsonObject s = Sharing.state;
		List<Row> out = new ArrayList<>();
		if (s == null) return out;
		if (mineTab) {
			JsonArray viewers = s.getAsJsonArray("viewers");
			for (JsonElement e : s.getAsJsonArray("players")) {
				JsonObject p = e.getAsJsonObject();
				String uuid = p.get("uuid").getAsString();
				List<String> parts = new ArrayList<>();
				for (JsonElement v : viewers) {
					JsonObject vo = v.getAsJsonObject();
					if (vo.get("uuid").getAsString().equals(uuid)) for (JsonElement x : vo.getAsJsonArray("parts")) parts.add(x.getAsString());
				}
				out.add(new Row(uuid, p.get("name").getAsString(), p.get("teammate").getAsBoolean(), parts));
			}
		} else {
			for (JsonElement e : s.getAsJsonArray("shared")) {
				JsonObject p = e.getAsJsonObject();
				List<String> parts = new ArrayList<>();
				for (JsonElement x : p.getAsJsonArray("parts")) parts.add(x.getAsString());
				out.add(new Row(p.get("uuid").getAsString(), p.get("name").getAsString(), p.get("online").getAsBoolean(), parts));
			}
		}
		return out;
	}

	private void toggle(Row r, String part) {
		List<String> next = new ArrayList<>(r.parts());
		if (!next.remove(part)) next.add(part);
		JsonObject req = new JsonObject();
		req.addProperty("op", "set");
		req.addProperty("viewer", r.uuid());
		JsonArray a = new JsonArray();
		next.forEach(a::add);
		req.add("parts", a);
		Sharing.request(req);
	}

	private void view(Row r) {
		JsonObject req = new JsonObject();
		req.addProperty("op", "view");
		req.addProperty("owner", r.uuid());
		Sharing.request(req);
	}

	private void open(Row r, String what) {
		JsonObject req = new JsonObject();
		req.addProperty("op", "open");
		req.addProperty("owner", r.uuid());
		req.addProperty("what", what);
		Sharing.request(req);
	}

	@Override
	public void tick() {
		if (seen != Sharing.version) rebuildWidgets();
	}

	@Override
	public void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float delta) {
		super.extractRenderState(g, mx, my, delta);
		int cx = width / 2;
		g.centeredText(font, title, cx, 12, 0xFFFFFFFF);
		g.centeredText(font, Component.translatable(mineTab ? "mclauncher.share.note_mine" : "mclauncher.share.note_theirs"), cx, 56, 0xFFA0A0A0);
		List<Row> rows = rows();
		if (Sharing.state == null) {
			g.centeredText(font, Component.translatable("mclauncher.share.loading"), cx, 80, 0xFFBFBFBF);
			return;
		}
		if (rows.isEmpty()) {
			g.centeredText(font, Component.translatable(mineTab ? "mclauncher.share.nobody_mine" : "mclauncher.share.nobody_theirs"), cx, 80, 0xFFBFBFBF);
			return;
		}
		int perPage = Math.max(1, (height - 60 - 90) / ROW);
		int y = 72;
		for (int i = page * perPage; i < rows.size() && i < (page + 1) * perPage; i++) {
			Row r = rows.get(i);
			int x = cx - 152;
			if (mineTab && r.flag()) {
				g.text(font, Component.translatable("mclauncher.share.teammate"), x, y + 5, 0xFFFFD98F, true);
				x += font.width(Component.translatable("mclauncher.share.teammate")) + 4;
			}
			if (!mineTab) {
				g.fill(x, y + 7, x + 4, y + 11, r.flag() ? 0xFF5BD35B : 0xFF7A7A7A);
				x += 8;
			}
			int max = cx - 34 - x;
			g.text(font, font.plainSubstrByWidth(r.name(), max), x, y + 5, 0xFFFFFFFF, true);
			y += ROW;
		}
	}

	@Override
	public void onClose() {
		minecraft.gui.setScreen(parent);
	}
}
