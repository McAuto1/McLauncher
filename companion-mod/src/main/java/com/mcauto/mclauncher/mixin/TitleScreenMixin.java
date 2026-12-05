package com.mcauto.mclauncher.mixin;

import com.mcauto.mclauncher.Splashes;
import net.minecraft.client.gui.components.SplashRenderer;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.resources.sounds.SimpleSoundInstance;
import net.minecraft.network.chat.Component;
import net.minecraft.sounds.SoundEvents;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Clicking the title screen phrase shows another one; the version line gets a signature. */
@Mixin(TitleScreen.class)
abstract class TitleScreenMixin extends Screen {
	@Shadow private SplashRenderer splash;

	private TitleScreenMixin(Component title) {
		super(title);
	}

	@Inject(method = "mouseClicked", at = @At("HEAD"), cancellable = true)
	private void mclauncher$nextSplash(MouseButtonEvent event, boolean doubleClick, CallbackInfoReturnable<Boolean> cir) {
		if (event.button() != 0 || splash == null) return;
		if (!Splashes.hit(splash, font, width, event.x(), event.y())) return;
		splash = Splashes.next();
		minecraft.getSoundManager().play(SimpleSoundInstance.forUI(SoundEvents.UI_BUTTON_CLICK, 1.0f));
		cir.setReturnValue(true);
	}

	// Bottom-left "Minecraft 26.3 (Modded)" + ", By McAuto, with Love" (Love in red).
	@WrapOperation(method = "extractRenderState",
		at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/GuiGraphicsExtractor;text(Lnet/minecraft/client/gui/Font;Ljava/lang/String;III)V"))
	private void mclauncher$signature(GuiGraphicsExtractor g, Font f, String text, int x, int y, int color, Operation<Void> original) {
		original.call(g, f, text, x, y, color);
		String by = ", By McAuto, with ";
		int x2 = x + f.width(text);
		original.call(g, f, by, x2, y, color);
		original.call(g, f, "Love", x2 + f.width(by), y, (color & 0xFF000000) | 0xFF5555);
	}
}
