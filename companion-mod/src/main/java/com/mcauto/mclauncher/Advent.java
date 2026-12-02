package com.mcauto.mclauncher;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.toasts.Toast;
import net.minecraft.client.gui.components.toasts.ToastManager;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundEvents;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashSet;
import java.util.Set;

/**
 * "Door 12 is ready" toasts. McLauncher writes the advent calendar to config/mclauncher-advent.json on Play
 * and again whenever a door is opened, so the game knows which doors are still shut.
 * Shows once when the game is ready, and again after midnight (server time) if a new door opened.
 */
public final class Advent {
	private static final Identifier BACKGROUND = Identifier.fromNamespaceAndPath("mclauncher", "toast/advent");
	private static final Identifier PRESENT = Identifier.fromNamespaceAndPath("mclauncher", "toast/present");
	private static final int TITLE = 0xFFFFD98F;
	private static final int BODY = 0xFFD4E2FF;

	record State(LocalDate first, LocalDate last, ZoneId zone, Set<LocalDate> opened) {
		LocalDate today() { return LocalDate.now(zone); }

		/** Door number (1 = first day) of a date. */
		int number(LocalDate d) { return (int) (d.toEpochDay() - first.toEpochDay()) + 1; }

		/** Doors that can be opened today but haven't been. */
		int waiting(LocalDate today) {
			int n = 0;
			LocalDate end = today.isBefore(last) ? today : last;
			for (LocalDate d = first; !d.isAfter(end); d = d.plusDays(1)) if (!opened.contains(d)) n++;
			return n;
		}
	}

	private static long readAt = -1;
	private static State state;
	private static LocalDate shownFor;
	private static int ticks;

	private Advent() {}

	static Path file() { return FabricLoader.getInstance().getConfigDir().resolve("mclauncher-advent.json"); }

	/** The calendar, read again whenever McLauncher rewrites the file. Null when there is none. */
	static State state() {
		Path f = file();
		try {
			long at = Files.exists(f) ? Files.getLastModifiedTime(f).toMillis() : 0;
			if (at == readAt) return state;
			readAt = at;
			state = at == 0 ? null : parse(Files.readString(f));
		} catch (Exception e) {
			state = null;
		}
		return state;
	}

	private static State parse(String json) {
		JsonObject o = JsonParser.parseString(json).getAsJsonObject();
		ZoneId zone = ZoneId.systemDefault();
		if (o.has("zone")) {
			try { zone = ZoneId.of(o.get("zone").getAsString()); } catch (Exception ignored) { /* keep this PC's zone */ }
		}
		Set<LocalDate> opened = new HashSet<>();
		if (o.has("opened")) for (JsonElement e : o.getAsJsonArray("opened")) opened.add(LocalDate.parse(e.getAsString()));
		return new State(LocalDate.parse(o.get("firstDoor").getAsString()), LocalDate.parse(o.get("lastDoor").getAsString()), zone, opened);
	}

	static void register() {
		ClientTickEvents.END_CLIENT_TICK.register(mc -> {
			if (++ticks % 40 != 0 || mc.gui.overlay() != null) return;
			State s = state();
			if (s == null) return;
			LocalDate today = s.today();
			if (today.equals(shownFor)) return;
			shownFor = today;
			int waiting = s.waiting(today);
			if (waiting == 0 || today.isBefore(s.first())) return;
			boolean todayShut = !today.isAfter(s.last()) && !s.opened().contains(today);
			Component title = todayShut
				? Component.translatable("mclauncher.advent.ready", s.number(today))
				: waiting == 1 ? Component.translatable("mclauncher.advent.waiting_one") : Component.translatable("mclauncher.advent.waiting", waiting);
			Component body = todayShut && waiting > 1
				? Component.translatable(waiting == 2 ? "mclauncher.advent.more_one" : "mclauncher.advent.more", waiting - 1)
				: Component.translatable(waiting == 1 ? "mclauncher.advent.open_one" : "mclauncher.advent.open_many");
			mc.gui.toastManager().addToast(new AdventToast(title, body));
		});
	}

	/** McLauncher-styled toast with a present. Stays about 8 seconds. */
	static final class AdventToast implements Toast {
		private final Component title;
		private final Component body;
		private Visibility visibility = Visibility.SHOW;

		AdventToast(Component title, Component body) {
			this.title = title;
			this.body = body;
		}

		@Override public Visibility getWantedVisibility() { return visibility; }

		@Override public void update(ToastManager manager, long visibleFor) {
			visibility = visibleFor < 8000 * manager.getNotificationDisplayTimeMultiplier() ? Visibility.SHOW : Visibility.HIDE;
		}

		@Override public SoundEvent getSoundEvent() { return SoundEvents.AMETHYST_BLOCK_CHIME; }

		@Override public Object getToken() { return Advent.class; }

		@Override public void extractRenderState(GuiGraphicsExtractor g, Font font, long visibleFor) {
			g.blitSprite(RenderPipelines.GUI_TEXTURED, BACKGROUND, 0, 0, width(), height());
			g.blitSprite(RenderPipelines.GUI_TEXTURED, PRESENT, 7, 7, 18, 18);
			g.text(font, title, 31, 7, TITLE, false);
			g.text(font, body, 31, 18, BODY, false);
		}
	}
}
