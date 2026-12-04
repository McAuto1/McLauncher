package com.mcauto.mclauncher.mixin;

import com.mcauto.mclauncher.NextSong;
import net.minecraft.client.Options;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.options.OptionsSubScreen;
import net.minecraft.client.gui.screens.options.SoundOptionsScreen;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Options → Music & Sounds gets a "Next song" button at the bottom of the list. */
@Mixin(SoundOptionsScreen.class)
abstract class SoundOptionsScreenMixin extends OptionsSubScreen {
	private SoundOptionsScreenMixin(Screen last, Options options, Component title) {
		super(last, options, title);
	}

	@Inject(method = "addOptions", at = @At("TAIL"))
	private void mclauncher$nextSong(CallbackInfo ci) {
		this.list.addBig(Button.builder(Component.translatable("mclauncher.options.next_song"), b -> NextSong.skip()).build());
	}
}
