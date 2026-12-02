package com.mcauto.mclauncher;

import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.network.chat.Component;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.Month;
import java.time.MonthDay;

/**
 * A line above the title screen logo: days to Christmas, then to New Year.
 * On Christmas Eve and New Year's Eve it counts hours and minutes. Uses this PC's clock.
 * Shown from November 1 to January 1.
 */
public final class Countdown {
	private static final int GOLD = 0xFFFFD98F;

	private Countdown() {}

	static void register() {
		ScreenEvents.AFTER_INIT.register((mc, screen, width, height) -> {
			if (!(screen instanceof TitleScreen)) return;
			ScreenEvents.afterExtract(screen).register((s, g, mouseX, mouseY, delta) -> {
				Component line = line(LocalDateTime.now());
				if (line != null) g.centeredText(Minecraft.getInstance().font, line, s.width / 2, 12, GOLD);
			});
		});
	}

	/** What to show at this moment, or null outside the season. */
	static Component line(LocalDateTime now) {
		LocalDate today = now.toLocalDate();
		MonthDay md = MonthDay.from(today);
		int year = today.getMonth() == Month.JANUARY ? today.getYear() - 1 : today.getYear();
		LocalDate christmas = LocalDate.of(year, 12, 25);
		LocalDate newYear = LocalDate.of(year + 1, 1, 1);

		if (md.equals(MonthDay.of(1, 1))) return Component.translatable("mclauncher.countdown.new_year_day");
		if (today.getMonth() == Month.JANUARY || today.getMonthValue() < 11) return null;
		if (today.equals(christmas)) return Component.translatable("mclauncher.countdown.christmas_day");
		if (today.equals(christmas.minusDays(1))) return Component.translatable("mclauncher.countdown.christmas_eve", hm(now, christmas));
		if (today.equals(newYear.minusDays(1))) return Component.translatable("mclauncher.countdown.new_year_eve", hm(now, newYear));
		boolean beforeChristmas = today.isBefore(christmas);
		long days = (beforeChristmas ? christmas : newYear).toEpochDay() - today.toEpochDay();
		String key = beforeChristmas ? "mclauncher.countdown.christmas" : "mclauncher.countdown.new_year";
		return Component.translatable(days == 1 ? key + "_one" : key, days);
	}

	/** "5 h 12 min" until midnight starting that day. */
	private static Component hm(LocalDateTime now, LocalDate day) {
		long min = Math.max(0, Duration.between(now, day.atStartOfDay()).toMinutes() + 1);
		return min >= 60
			? Component.translatable("mclauncher.countdown.hm", min / 60, min % 60)
			: Component.translatable("mclauncher.countdown.m", min);
	}
}
