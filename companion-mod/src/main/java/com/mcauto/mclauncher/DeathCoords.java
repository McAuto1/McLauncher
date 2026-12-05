package com.mcauto.mclauncher;

import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.DeathScreen;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;

/** Where you died, as numbers only (no waypoint, no arrow): on the death screen and once in chat. */
public final class DeathCoords {
	private static DeathScreen shownFor;

	private DeathCoords() {}

	static void register() {
		ScreenEvents.AFTER_INIT.register((mc, screen, width, height) -> {
			if (!(screen instanceof DeathScreen death) || mc.player == null) return;
			Component line = line(mc);
			if (shownFor != death) {
				shownFor = death;
				mc.gui.hud.getChat().addClientSystemMessage(line.copy().withColor(0xBFBFBF));
			}
			ScreenEvents.afterExtract(screen).register((s, g, mx, my, delta) -> g.centeredText(mc.font, line, s.width / 2, 114, 0xFFFFD98F));
		});
	}

	private static Component line(Minecraft mc) {
		BlockPos p = mc.player.blockPosition();
		Identifier dim = mc.player.level().dimension().identifier();
		String key = switch (dim.toString()) {
			case "minecraft:overworld" -> "mclauncher.death.overworld";
			case "minecraft:the_nether" -> "mclauncher.death.nether";
			case "minecraft:the_end" -> "mclauncher.death.end";
			default -> null;
		};
		Component where = key == null ? Component.literal(dim.getPath()) : Component.translatable(key);
		return Component.translatable("mclauncher.death.at", p.getX(), p.getY(), p.getZ(), where);
	}
}
