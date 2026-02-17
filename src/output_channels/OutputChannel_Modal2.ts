/*
 * 'Shell commands' plugin for Obsidian.
 * Copyright (C) 2021 - 2025 Jarkko Linnanvirta
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, version 3.0 of the License.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 *
 * Contact the author (Jarkko Linnanvirta): https://github.com/Taitava/
 */

import {
    OutputChannel,
} from "./OutputChannel";
import {
    getOutputChannelClasses,
    initializeOutputChannel,
    OutputStreams,
} from "./OutputChannelFunctions";
import {Setting, TextAreaComponent} from "obsidian";
import {
    OutputHandlerCode,
    OutputStream,
} from "./OutputHandlerCode";
import SC_Plugin from "../main";
import {ShellCommandParsingResult, TShellCommand} from "../TShellCommand";
import {SC_Modal} from "../SC_Modal";
import {getSelectionFromTextarea} from "../Common";
import {
    CmdOrCtrl,
    isCmdOrCtrlPressed,
} from "../Hotkeys";
import {EOL} from "os";

export class OutputChannel_Modal2 extends OutputChannel {
    protected static readonly title = "Modal";

    private modal: OutputModal;

    protected initialize(): void {
        // Initialize a modal (but don't open yet)
        this.modal = new OutputModal(
            this.plugin,
            this.t_shell_command,
            this.shell_command_parsing_result,
            this.processTerminator,
        );
        this.modal.modalEl.addClass('SC-Static-Modal');
    }

    protected async _handleBuffered(outputs: OutputStreams, error_code: number | null): Promise<void> {
        // Pass outputs to modal
        this.modal.setOutputContents(outputs);

        // Define a possible error code to be shown on the modal.
        if (error_code !== null) {
            this.modal.setExitCode(error_code);
        }

        // Done
        this.modal.open();
    }

    protected async _handleRealtime(outputContent: string, outputStreamName: OutputStream): Promise<void> {
        console.log('Modal2 realtime'); // todo: remove this
        this.modal.addOutputContent(outputStreamName, outputContent);
        if (!this.modal.isOpen()) {
            this.modal.open();
        }
    }

    /**
     * @param exitCode Can be null if user terminated the process by clicking a button. In other places exitCode can be null if process is still running, but here that cannot be the case.
     *
     * @protected
     */
    protected _endRealtime(exitCode: number | null) {
        // Delete terminator button as the process is already ended.
        this.modal.removeProcessTerminatorButton();

        // Pass exitCode to the modal
        this.modal.setExitCode(exitCode);
    }

}

class OutputModal extends SC_Modal {

    private readonly t_shell_command: TShellCommand;
    private readonly shell_command_parsing_result: ShellCommandParsingResult;
    private exit_code: number | null = null; // TODO: Think about changing the logic: exit code could be undefined when it's not received, and null when a user has terminated the execution. The change needs to be done in the whole plugin, although I only wrote about it in this OutputModal class.

    // Fields and HTML elements
    private outputFieldsContainer: HTMLElement;
    private outputFields: {[key in OutputStream]: HTMLElement};
    private exitCodeElement: HTMLElement;
    private processTerminatorButtonContainer: HTMLElement;

    constructor(
        plugin: SC_Plugin,
        t_shell_command: TShellCommand,
        shell_command_parsing_result: ShellCommandParsingResult,
        private processTerminator: (() => void) | null,
    ) {
        super(plugin);

        this.t_shell_command = t_shell_command;
        this.shell_command_parsing_result = shell_command_parsing_result;

        this.createOutputFields();
    }

    /**
     * Called when doing "buffered" output handling.
     *
     * @param outputs
     */
    public setOutputContents(outputs: OutputStreams) {
        Object.getOwnPropertyNames(outputs).forEach((outputStreamName: OutputStream) => {
            const outputField: HTMLElement = this.outputFields[outputStreamName];


            // Set field value
            const outputContent = outputs[outputStreamName];
            console.log(outputContent);
            outputField.innerHTML = (outputContent as string); // as string = outputContent is not undefined because of the .forEach() loop.
        });
    }

    /**
     * Called when doing "realtime" output handling.
     *
     * @param outputStreamName
     * @param outputContent
     */
    public addOutputContent(outputStreamName: OutputStream, outputContent: string) {
        const outputField: HTMLElement = this.outputFields[outputStreamName];

        // Update field value
        outputField.innerHTML = (outputField.innerHTML + outputContent);
    }

    public onOpen(): void {
        super.onOpen();
        this.modalEl.addClass("SC-modal-output");

        // Heading
        const heading = this.shell_command_parsing_result.alias;
        this.titleEl.innerText = heading ? heading : "Shell command output";  // TODO: Use this.setTitle() instead.

        // // Shell command preview
        // this.modalEl.createEl("pre", {
        //     text: this.shell_command_parsing_result.unwrappedShellCommandContent, // Use unwrapped shell command content, as that's shorter to display, and wrappers probably don't contain so interesting content.
        //     attr: {class: "SC-no-margin SC-wrappable"}} // No margin so that exit code will be near.
        // );

        // // Container for terminating button and exit code
        // const processResultContainer = this.modalEl.createDiv();

        // // 'Request to terminate the process' icon button
        // if (this.processTerminator) {
        //     this.processTerminatorButtonContainer = processResultContainer.createEl('span');
        //     this.plugin.createRequestTerminatingButton(this.processTerminatorButtonContainer, this.processTerminator);
        // }
        //
        // // Exit code (put on same line with process terminator button, if exists)
        // this.exitCodeElement = processResultContainer.createEl("small", {text: "Executing...", attr: {style: "font-weight: bold;"}}); // Show "Executing..." before an actual exit code is received.
        // if (this.exit_code !== null) {
        //     this.displayExitCode();
        // }

        // Output fields
        this.modalEl.insertAdjacentElement("beforeend",this.outputFieldsContainer);
    }

    private createOutputFields() {
        // Create a parent-less container. onOpen() will place it in the correct place.
        this.outputFieldsContainer = document.createElement('div');

        // Create field containers in correct order
        let stdoutFieldContainer: HTMLDivElement;
        let stderrFieldContainer: HTMLDivElement;
        switch (this.t_shell_command.getOutputChannelOrder()) {
            case "stdout-first": {
                stdoutFieldContainer = this.outputFieldsContainer.createDiv();
                stderrFieldContainer = this.outputFieldsContainer.createDiv();
                break;
            }
            case "stderr-first": {
                stderrFieldContainer = this.outputFieldsContainer.createDiv();
                stdoutFieldContainer = this.outputFieldsContainer.createDiv();
                break;
            }
        }

        // Create fields
        this.outputFields = {
            stdout: this.createOutputField("stdout", stdoutFieldContainer),
            stderr: this.createOutputField("stderr", stderrFieldContainer),
        };
    }

    private createOutputField(output_stream: OutputStream, containerElement: HTMLElement) {
        // Textarea
        const div = containerElement.createEl("div");
        div.addClass("SC-terminal", "SC-output-channel-modal-textarea-container", "SC-no-top-border", "SC-" + output_stream);
        return div;
    }

    private async redirectOutput(outputChannelName: OutputHandlerCode, outputStreamName: OutputStream, sourceTextarea: HTMLTextAreaElement): Promise<void> {
        const outputContent =
            getSelectionFromTextarea(sourceTextarea, true) // Use the selection, or...
            ?? sourceTextarea.value // ...use the whole text, if nothing is selected.
        ;
        const output_streams: OutputStreams = {
            [outputStreamName]: outputContent,
        };
        const outputChannel = initializeOutputChannel(
            outputChannelName,
            this.plugin,
            this.t_shell_command,
            this.shell_command_parsing_result,
            "buffered", // Use "buffered" mode even if this modal was opened in "realtime" mode, because at this point the output redirection is a single-time job, not recurring.
            this.processTerminator,
        );
        await outputChannel.handleBuffered(output_streams, this.exit_code, false); // false: Disable output wrapping as it's already wrapped before the output content was passed to this modal.
    }

    public removeProcessTerminatorButton() {
        if (this.processTerminatorButtonContainer) {
            this.processTerminatorButtonContainer.remove();
        }
    }

    /**
     * Should be called only if an exit code was received.
     *
     * @param exit_code Can be null if user terminated the process by clicking a button.
     */
    public setExitCode(exit_code: number | null) {
        this.exit_code = exit_code;

        // Try to show the exit code.
        if (this.isOpen()) {
            if (null === this.exit_code) {
                // User has terminated the process, so there's no exit code even though the process has ended.
                this.exitCodeElement.innerText = "User terminated";
            } else {
                // displayExistCode() can only be called if onOpen() has been called before.
                // If onOpen() will be called later, it will call displayExitCode() itself when it sees that this.exit_code is defined.
                this.displayExitCode();
            }
        }
    }

    private displayExitCode() {
        if (null === this.exit_code) {
            // Currently there are two callers for this method, and both of them does a null check on the exit code before'
            // the call, so we'll never get here in practise.
            // TODO: Remove this checking/throwing and make this method able to display three texts: a) an exit code, b) Executing..., or c) User terminated.
            throw new Error("Cannot display exit code because it's null");
        }
        this.exitCodeElement.innerText = "Exit code: " + this.exit_code.toString();
    }

    protected approve(): void {
        // No need to perform any action, just close the modal.
        this.close();
    }
}